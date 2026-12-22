/**
 * Reads an Activity Flex report: pure functions, no network. Money, quantities, prices and rates
 * are exact integers of 10^-18 (`exact`), never floats, so every digit the report gives is kept;
 * `toMajor` rounds once to the currency's minor unit and only then makes the number a feed route
 * takes.
 */
import { PluginError } from '@goaldy/sdk/plugin'
import { XMLParser } from 'fast-xml-parser'

/** The sections the plugin reads, in the order `missing` lists them. */
export const SECTIONS = ['AccountInformation', 'OpenPositions', 'CashReport', 'EquitySummaryInBase', 'Trades', 'CashTransactions'] as const
export type Section = typeof SECTIONS[number]

/** How many decimals an `Exact` holds: more than any report gives (a crypto quantity has 8). */
export const SCALE = 18

/** A decimal as an exact integer of 10^-18: 12.50 is 12_500_000_000_000_000_000n (`exact('12.50')`). */
export type Exact = bigint

/** One, as an `Exact`. */
export const ONE: Exact = 10n ** BigInt(SCALE)

export interface Position {
  conid: string
  isin: string
  symbol: string
  description: string
  position: Exact
  markPrice: Exact
  positionValue: Exact
  costBasisMoney: Exact | null
  currency: string
  fxRateToBase: Exact
  assetCategory: string
  subCategory: string
  side: string
  reportDate: string
}

export interface CashBalance {
  /** A currency code, or `BASE_SUMMARY` for the total in the base currency. */
  currency: string
  endingCash: Exact
}

export interface EquityDay {
  reportDate: string
  total: Exact
  cash: Exact | null
  stock: Exact | null
  dividendAccruals: Exact | null
  interestAccruals: Exact | null
}

export interface Trade {
  transactionID: string
  tradeID: string
  ibExecID: string
  /** `YYYY-MM-DDTHH:mm:ss`, the provider's own clock, or `YYYY-MM-DD` when it gives no time. */
  dateTime: string
  tradeDate: string
  buySell: string
  quantity: Exact
  tradePrice: Exact
  proceeds: Exact
  ibCommission: Exact
  /** The currency of `ibCommission`; the trade's own currency when the report leaves it out. */
  ibCommissionCurrency: string
  netCash: Exact
  currency: string
  fxRateToBase: Exact
  assetCategory: string
  /** `ETF`, `COMMON`, `REIT`, `ADR`…; empty on a conversion. */
  subCategory: string
  /** `O` opens a position, `C` closes one (`C;O` both); empty on a conversion. */
  openCloseIndicator: string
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
  amount: Exact
  currency: string
  fxRateToBase: Exact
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
  /**
   * The sections the query lacks. A section present with no rows is not missing; Trades or Open
   * Positions holding rows only at another level of detail is.
   */
  missing: Section[]
}

export interface FlexReport {
  statements: FlexStatement[]
}

const fail = (message: string): never => { throw new PluginError('plugin-error', message) }

const DECIMAL = /^([+-]?)(\d*)(?:\.(\d*))?$/

/**
 * A decimal string as an exact integer of 10^-18: every digit a report gives is kept. Digits past
 * the eighteenth (never seen) are rounded half away from zero. Negative zero is zero.
 */
export function exact(decimal: string): Exact {
  const m = DECIMAL.exec(decimal.trim())
  if (!m || (m[2] === '' && (m[3] ?? '') === '')) return fail(`"${decimal.slice(0, 40)}" is not a decimal number.`)
  const [, sign, whole, fraction = ''] = m
  let units = BigInt(whole || '0') * ONE + BigInt(fraction.slice(0, SCALE).padEnd(SCALE, '0'))
  if (fraction.length > SCALE && fraction[SCALE]! >= '5') units += 1n
  return sign === '-' ? -units : units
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
 * An exact value as major units of `currency`, rounded once to its minor unit, half away from zero:
 * the number a feed route takes. Never negative zero.
 */
export function toMajor(value: Exact, currency: string): number {
  const digits = digitsOf(currency)
  const step = 10n ** BigInt(SCALE - digits)
  const abs = value < 0n ? -value : value
  const minor = (abs + step / 2n) / step
  if (minor === 0n) return 0
  const text = minor.toString().padStart(digits + 1, '0')
  const major = digits === 0 ? text : `${text.slice(0, -digits)}.${text.slice(-digits)}`
  return Number(value < 0n ? `-${major}` : major)
}

const FLEX_DATE = /^(\d{4})-?(\d{2})-?(\d{2})(?:;(\d{2})(\d{2})(\d{2}))?$/
const DATE_TIME_FORMAT = 'yyyyMMdd;HHmmss'

function dateParts(value: string): { date: string; time: string | null } {
  const text = value.trim()
  const m = FLEX_DATE.exec(text)
  if (!m) {
    // A date and time joined by anything but ";" (or by nothing): name the one format the plugin reads.
    if (/^\d{8}\D?\d{6}$/.test(text) || /^\d{8}[^;]/.test(text)) {
      return fail(`"${value.slice(0, 40)}" is not a date and time in ${DATE_TIME_FORMAT}: set the Flex Query's date format to yyyyMMdd, its time format to HHmmss and its separator to ";".`)
    }
    return fail(`"${value.slice(0, 40)}" is not a date in yyyyMMdd: set the Flex Query's date format to yyyyMMdd.`)
  }
  const date = `${m[1]}-${m[2]}-${m[3]}`
  const d = new Date(`${date}T00:00:00Z`)
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== date) {
    return fail(`"${value.slice(0, 40)}" is not a date in yyyyMMdd: set the Flex Query's date format to yyyyMMdd.`)
  }
  if (m[4] === undefined) return { date, time: null }
  if (Number(m[4]) > 23 || Number(m[5]) > 59 || Number(m[6]) > 59) {
    return fail(`"${value.slice(0, 40)}" has no real time of day: a time is HHmmss, from 000000 to 235959.`)
  }
  return { date, time: `${m[4]}:${m[5]}:${m[6]}` }
}

/** A Flex date (`yyyyMMdd`, with or without `;HHmmss`; or `yyyy-MM-dd`) as `YYYY-MM-DD`. */
export function flexDate(value: string): string {
  return dateParts(value).date
}

/** A Flex date and time (`yyyyMMdd;HHmmss`, or a bare date) as `YYYY-MM-DDTHH:mm:ss` (or `YYYY-MM-DD`). */
export function flexDateTime(value: string): string {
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
    const t = typeof v === 'string' ? v.trim() : ''
    return t !== '' ? t : null
  }
  const need = (attr: string): string => raw(attr) ?? fail(`The report's ${name} has no ${attr}: tick it in the Flex Query.`)
  return {
    text: (attr: string): string => raw(attr) ?? '',
    need,
    num: (attr: string): Exact => exact(need(attr)),
    optNum: (attr: string): Exact | null => { const v = raw(attr); return v === null ? null : exact(v) },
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

/**
 * The rows of a section at one level of detail (`EXECUTION` trades, `SUMMARY` positions, `DETAIL`
 * cash transactions); a row
 * without the attribute counts. `onlyOther` when the section holds rows, of any element, but none
 * at that level: the level is unticked in the query, which is a missing section, not an empty one.
 */
function leveled(section: unknown, row: string, level: string): { rows: Element[]; onlyOther: boolean } {
  const all = rowsOf(section, row)
  const rows = all.filter((el) => { const v = el.levelOfDetail; return v === undefined || String(v).trim().toUpperCase() === level })
  const children = isElement(section) && Object.values(section).some((v) => typeof v === 'object' && v !== null)
  return { rows, onlyOther: rows.length === 0 && children }
}

function statementOf(st: Element): FlexStatement {
  const s = reader('FlexStatement', st)
  const openPositions = leveled(st.OpenPositions, 'OpenPosition', 'SUMMARY')
  const tradeRows = leveled(st.Trades, 'Trade', 'EXECUTION')
  // A summary level ticked beside the detail one repeats each dividend and deposit: detail only.
  const cashRows = leveled(st.CashTransactions, 'CashTransaction', 'DETAIL')
  const missing = SECTIONS.filter((name) => st[name] === undefined
    || (name === 'OpenPositions' && openPositions.onlyOther) || (name === 'Trades' && tradeRows.onlyOther)
    || (name === 'CashTransactions' && cashRows.onlyOther))
  const info = isElement(st.AccountInformation) ? reader('AccountInformation', st.AccountInformation) : null

  const positions = openPositions.rows.map((el): Position => {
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

  const trades = tradeRows.rows.map((el): Trade => {
    const r = reader('Trade', el)
    return {
      transactionID: r.need('transactionID'), tradeID: r.text('tradeID'), ibExecID: r.text('ibExecID'),
      dateTime: r.dateTime('dateTime'), tradeDate: r.date('tradeDate'), buySell: r.need('buySell'),
      quantity: r.num('quantity'), tradePrice: r.num('tradePrice'), proceeds: r.num('proceeds'),
      ibCommission: r.num('ibCommission'), ibCommissionCurrency: r.text('ibCommissionCurrency') || r.need('currency'),
      netCash: r.num('netCash'), currency: r.need('currency'),
      fxRateToBase: r.num('fxRateToBase'), assetCategory: r.need('assetCategory'),
      subCategory: r.text('subCategory'), openCloseIndicator: r.text('openCloseIndicator'), conid: r.text('conid'),
      isin: r.text('isin'), symbol: r.need('symbol'), description: r.text('description'),
      notes: r.text('notes').split(';').map((n) => n.trim()).filter((n) => n !== ''),
    }
  })

  const cashTransactions = cashRows.rows.map((el): CashTransaction => {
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
