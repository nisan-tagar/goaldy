/**
 * Reads an Activity Flex report: pure functions, no network. Money, quantities and prices are
 * exact integers of millionths (`exact`), never floats; `toMajor` rounds once to the currency's
 * minor unit and only then makes the number a feed route takes.
 */
import { PluginError } from '@goaldy/sdk/plugin'
import { XMLParser } from 'fast-xml-parser'

/** The sections the plugin reads, in the order `missing` lists them. */
export const SECTIONS = ['AccountInformation', 'OpenPositions', 'CashReport', 'EquitySummaryInBase', 'Trades', 'CashTransactions'] as const
export type Section = typeof SECTIONS[number]

/** A decimal as an exact integer of millionths: 12.50 is 12_500_000n. */
export type Micros = bigint

export interface Position {
  conid: string
  isin: string
  symbol: string
  description: string
  position: Micros
  markPrice: Micros
  positionValue: Micros
  costBasisMoney: Micros | null
  currency: string
  fxRateToBase: Micros
  assetCategory: string
  subCategory: string
  side: string
  reportDate: string
}

export interface CashBalance {
  /** A currency code, or `BASE_SUMMARY` for the total in the base currency. */
  currency: string
  endingCash: Micros
}

export interface EquityDay {
  reportDate: string
  total: Micros
  cash: Micros | null
  stock: Micros | null
  dividendAccruals: Micros | null
  interestAccruals: Micros | null
}

export interface Trade {
  transactionID: string
  tradeID: string
  ibExecID: string
  /** `YYYY-MM-DDTHH:mm:ss`, the provider's own clock, or `YYYY-MM-DD` when it gives no time. */
  dateTime: string
  tradeDate: string
  buySell: string
  quantity: Micros
  tradePrice: Micros
  proceeds: Micros
  ibCommission: Micros
  /** The currency of `ibCommission`; the trade's own currency when the report leaves it out. */
  ibCommissionCurrency: string
  netCash: Micros
  currency: string
  fxRateToBase: Micros
  assetCategory: string
  conid: string
  isin: string
  symbol: string
  description: string
  /** The note codes, split: `P` a partial execution, `R` a dividend reinvestment. */
  notes: string[]
}

export interface CashTransaction {
  type: string
  transactionID: string
  actionID: string
  amount: Micros
  currency: string
  fxRateToBase: Micros
  /** `YYYY-MM-DDTHH:mm:ss`, or `YYYY-MM-DD` when it gives no time. */
  dateTime: string
  /** The day of `dateTime`. */
  date: string
  settleDate: string | null
  reportDate: string | null
  conid: string
  isin: string
  symbol: string
  description: string
}

export interface FlexStatement {
  accountId: string
  /** The account's alias; null when it has none (the holder's name is never read). */
  alias: string | null
  customerType: string | null
  /** Null only when the query lacks Account Information (listed in `missing`). */
  baseCurrency: string | null
  from: string
  to: string
  positions: Position[]
  cash: CashBalance[]
  equity: EquityDay[]
  trades: Trade[]
  cashTransactions: CashTransaction[]
  /** The sections the query lacks. A section present with no rows is not missing. */
  missing: Section[]
}

export interface FlexReport {
  statements: FlexStatement[]
}

const fail = (message: string): never => { throw new PluginError('plugin-error', message) }

const DECIMAL = /^([+-]?)(\d*)(?:\.(\d*))?$/

/**
 * A decimal string as an exact integer of millionths. Digits past the sixth are rounded half away
 * from zero (a report rarely has them). Negative zero is zero.
 */
export function exact(decimal: string): Micros {
  const m = DECIMAL.exec(decimal.trim())
  if (!m || (m[2] === '' && (m[3] ?? '') === '')) return fail(`"${decimal.slice(0, 40)}" is not a decimal number.`)
  const [, sign, whole, fraction = ''] = m
  let micros = BigInt(whole || '0') * 1_000_000n + BigInt(fraction.slice(0, 6).padEnd(6, '0'))
  if (fraction.length > 6 && fraction[6]! >= '5') micros += 1n
  return sign === '-' ? -micros : micros
}

const minorDigits = new Map<string, number>()
function digitsOf(currency: string): number {
  let d = minorDigits.get(currency)
  if (d === undefined) {
    try {
      d = new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2
    } catch {
      return fail(`"${currency.slice(0, 12)}" is not a currency code.`)
    }
    minorDigits.set(currency, d)
  }
  return d
}

/**
 * Millionths as major units of `currency`, rounded once to its minor unit, half away from zero:
 * the number a feed route takes. Never negative zero.
 */
export function toMajor(value: Micros, currency: string): number {
  const digits = digitsOf(currency)
  const step = 10n ** BigInt(6 - digits)
  const abs = value < 0n ? -value : value
  const minor = (abs + step / 2n) / step
  if (minor === 0n) return 0
  const text = minor.toString().padStart(digits + 1, '0')
  const major = digits === 0 ? text : `${text.slice(0, -digits)}.${text.slice(-digits)}`
  return Number(value < 0n ? `-${major}` : major)
}

const FLEX_DATE = /^(\d{4})-?(\d{2})-?(\d{2})(?:[;T ,](\d{2}):?(\d{2}):?(\d{2}))?$/

function dateParts(value: string): { date: string; time: string | null } {
  const m = FLEX_DATE.exec(value.trim())
  const date = m ? `${m[1]}-${m[2]}-${m[3]}` : ''
  const d = m ? new Date(`${date}T00:00:00Z`) : null
  if (!m || !d || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== date) {
    return fail(`"${value.slice(0, 40)}" is not a date in yyyyMMdd: set the Flex Query's date format to yyyyMMdd.`)
  }
  return { date, time: m[4] ? `${m[4]}:${m[5]}:${m[6]}` : null }
}

/** A Flex date (`yyyyMMdd`, with or without `;HHmmss`; or `yyyy-MM-dd`) as `YYYY-MM-DD`. */
export function flexDate(value: string): string {
  return dateParts(value).date
}

function flexDateTime(value: string): string {
  const { date, time } = dateParts(value)
  return time ? `${date}T${time}` : date
}

type Element = Record<string, unknown>

/** The rows inside each section, by the element name of one row. */
const ROWS = ['FlexStatement', 'OpenPosition', 'CashReportCurrency', 'EquitySummaryByReportDateInBase', 'Trade', 'CashTransaction'] as const

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '',
  parseAttributeValue: false,
  parseTagValue: false,
  isArray: (name) => (ROWS as readonly string[]).includes(name),
})

/** Reads one element's attributes, naming the element in any failure. */
function reader(name: string, el: Element) {
  const raw = (attr: string): string | null => {
    const v = el[attr]
    return typeof v === 'string' && v.trim() !== '' ? v : null
  }
  const need = (attr: string): string => raw(attr) ?? fail(`The report's ${name} has no ${attr}: tick it in the Flex Query.`)
  return {
    text: (attr: string): string => raw(attr) ?? '',
    need,
    num: (attr: string): Micros => exact(need(attr)),
    optNum: (attr: string): Micros | null => { const v = raw(attr); return v === null ? null : exact(v) },
    date: (attr: string): string => flexDate(need(attr)),
    optDate: (attr: string): string | null => { const v = raw(attr); return v === null ? null : flexDate(v) },
    dateTime: (attr: string): string => flexDateTime(need(attr)),
  }
}

const isElement = (v: unknown): v is Element => typeof v === 'object' && v !== null && !Array.isArray(v)

/** The rows of a section: none when it is absent or empty. */
function rowsOf(section: unknown, row: string): Element[] {
  if (!isElement(section)) return []
  const rows = section[row]
  return Array.isArray(rows) ? rows.filter(isElement) : []
}

function statementOf(st: Element): FlexStatement {
  const s = reader('FlexStatement', st)
  const missing = SECTIONS.filter((name) => st[name] === undefined)
  const info = isElement(st.AccountInformation) ? reader('AccountInformation', st.AccountInformation) : null

  const positions = rowsOf(st.OpenPositions, 'OpenPosition').map((el): Position => {
    const r = reader('OpenPosition', el)
    return {
      conid: r.text('conid'), isin: r.text('isin'), symbol: r.need('symbol'), description: r.text('description'),
      position: r.num('position'), markPrice: r.num('markPrice'), positionValue: r.num('positionValue'),
      costBasisMoney: r.optNum('costBasisMoney'), currency: r.need('currency'), fxRateToBase: r.num('fxRateToBase'),
      assetCategory: r.need('assetCategory'), subCategory: r.text('subCategory'), side: r.text('side'),
      reportDate: r.date('reportDate'),
    }
  })

  const cash = rowsOf(st.CashReport, 'CashReportCurrency').map((el): CashBalance => {
    const r = reader('CashReportCurrency', el)
    return { currency: r.need('currency'), endingCash: r.num('endingCash') }
  })

  const equity = rowsOf(st.EquitySummaryInBase, 'EquitySummaryByReportDateInBase').map((el): EquityDay => {
    const r = reader('EquitySummaryByReportDateInBase', el)
    return {
      reportDate: r.date('reportDate'), total: r.num('total'), cash: r.optNum('cash'), stock: r.optNum('stock'),
      dividendAccruals: r.optNum('dividendAccruals'), interestAccruals: r.optNum('interestAccruals'),
    }
  })

  const trades = rowsOf(st.Trades, 'Trade').map((el): Trade => {
    const r = reader('Trade', el)
    return {
      transactionID: r.need('transactionID'), tradeID: r.text('tradeID'), ibExecID: r.text('ibExecID'),
      dateTime: r.dateTime('dateTime'), tradeDate: r.date('tradeDate'), buySell: r.need('buySell'),
      quantity: r.num('quantity'), tradePrice: r.num('tradePrice'), proceeds: r.num('proceeds'),
      ibCommission: r.num('ibCommission'), ibCommissionCurrency: r.text('ibCommissionCurrency') || r.need('currency'),
      netCash: r.num('netCash'), currency: r.need('currency'),
      fxRateToBase: r.num('fxRateToBase'), assetCategory: r.need('assetCategory'), conid: r.text('conid'),
      isin: r.text('isin'), symbol: r.need('symbol'), description: r.text('description'),
      notes: r.text('notes').split(';').map((n) => n.trim()).filter((n) => n !== ''),
    }
  })

  const cashTransactions = rowsOf(st.CashTransactions, 'CashTransaction').map((el): CashTransaction => {
    const r = reader('CashTransaction', el)
    const dateTime = r.dateTime('dateTime')
    return {
      type: r.need('type'), transactionID: r.need('transactionID'), actionID: r.text('actionID'),
      amount: r.num('amount'), currency: r.need('currency'), fxRateToBase: r.num('fxRateToBase'),
      dateTime, date: dateTime.slice(0, 10), settleDate: r.optDate('settleDate'), reportDate: r.optDate('reportDate'),
      conid: r.text('conid'), isin: r.text('isin'), symbol: r.text('symbol'), description: r.text('description'),
    }
  })

  return {
    accountId: s.need('accountId'),
    alias: info?.text('acctAlias') || null,
    customerType: info?.text('customerType') || null,
    baseCurrency: info?.text('currency') || null,
    from: s.date('fromDate'),
    to: s.date('toDate'),
    positions, cash, equity, trades, cashTransactions, missing,
  }
}

/** Parses the text of an Activity Flex report. */
export function parseReport(xml: string): FlexReport {
  let doc: unknown
  try {
    doc = parser.parse(xml)
  } catch {
    return fail('The answer is not a Flex report: it is not XML.')
  }
  const root = isElement(doc) ? doc.FlexQueryResponse : undefined
  if (!isElement(root)) return fail('The answer is not a Flex report.')
  const statements = rowsOf(root.FlexStatements, 'FlexStatement').map(statementOf)
  return { statements }
}
