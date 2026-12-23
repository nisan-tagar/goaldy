/**
 * The recorded test report: an Activity Flex Query answer in the real report's shape, built from
 * invented values only. Two accounts (U0000001 and U0000002), base currency USD, a second cash
 * currency (EUR), invented securities, one currency conversion, dividends with and without a
 * withholding-tax row, a deposit, a withdrawal, interest rows and a month of value points.
 *
 * `report.xml.txt` is this function's output, checked in; `write-report.ts` rewrites it.
 * Nothing here comes from a real report: change a value here, never in the file.
 */

export type Section = 'AccountInformation' | 'OpenPositions' | 'CashReport' | 'EquitySummaryInBase' | 'Trades' | 'CashTransactions'

export interface BuildOptions {
  /** Sections left out of every statement, as a query without them. */
  omit?: Section[] | undefined
  /** Sections present in every statement with no rows. */
  empty?: Section[] | undefined
  /** Cash transactions added after an account's own, by account ID (attributes as `cashTx` takes them). */
  extraCashTransactions?: Record<string, Attrs[]> | undefined
  /** The statements' first and last day (`yyyyMMdd`), as a request with a date range gets them. */
  period?: { from: string; to: string } | undefined
  /** Positions added after an account's own, by account ID: attributes over an invented stock's. */
  extraPositions?: Record<string, Attrs[]> | undefined
  /** Only these accounts' statements, in this order. */
  accounts?: string[] | undefined
}

type Attrs = Record<string, string>

const FROM = '20261101'
const TO = '20261130'
const BASE = 'USD'

const escape = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const row = (name: string, attrs: Attrs) =>
  `<${name} ${Object.entries(attrs).map(([k, v]) => `${k}="${escape(v)}"`).join(' ')} />`

/** Cents as a Flex decimal: 150025 is "1500.25", -45 is "-0.45". */
const money = (cents: number) => {
  const sign = cents < 0 ? '-' : ''
  const abs = Math.abs(cents)
  return `${sign}${Math.trunc(abs / 100)}.${String(abs % 100).padStart(2, '0')}`
}

/** The weekdays of November 2026, as Flex dates. */
function weekdays(): string[] {
  const out: string[] = []
  for (let d = 1; d <= 30; d++) {
    const day = new Date(Date.UTC(2026, 10, d)).getUTCDay()
    if (day !== 0 && day !== 6) out.push(`202611${String(d).padStart(2, '0')}`)
  }
  return out
}

interface Account {
  id: string
  alias: string
  customerType: string
  positions: Attrs[]
  cash: Array<[currency: string, cents: number]>
  /** The first day's cash and stock in cents, and how much the stock grows each day. */
  equity: { cash: number; stock: number; step: number }
  trades: Attrs[]
  cashTransactions: Attrs[]
}

const security = {
  ACME: { conid: '100000001', isin: 'US0000000101', symbol: 'ACME', description: 'ACME WIDGETS INC', listingExchange: 'NASDAQ' },
  GLBX: { conid: '100000002', isin: 'US0000000202', symbol: 'GLBX', description: 'GLOBEX WORLD EQUITY ETF', listingExchange: 'ARCA' },
  INIT: { conid: '100000003', isin: 'DE0000000303', symbol: 'INIT', description: 'INITECH AG', listingExchange: 'IBIS' },
  ACMEC: { conid: '100000004', isin: '', symbol: 'ACME  261218C00200000', description: 'ACME 18DEC26 200 C', listingExchange: 'CBOE' },
} as const

/** Each security's sub-category, as a trade row carries it (empty on a conversion). */
const subCategory: Record<keyof typeof security | 'EURUSD', string> = { ACME: 'COMMON', GLBX: 'ETF', INIT: 'COMMON', ACMEC: 'C', EURUSD: '' }

function position(account: string, s: keyof typeof security, p: Attrs): Attrs {
  const sec = security[s]
  return {
    accountId: account, currency: p.currency ?? BASE, fxRateToBase: p.fxRateToBase ?? '1',
    assetCategory: p.assetCategory ?? 'STK', subCategory: p.subCategory ?? 'COMMON',
    symbol: sec.symbol, description: sec.description, conid: sec.conid, isin: sec.isin, listingExchange: sec.listingExchange,
    reportDate: TO, position: p.position!, markPrice: p.markPrice!, positionValue: p.positionValue!,
    costBasisMoney: p.costBasisMoney!, side: p.side ?? 'Long', levelOfDetail: 'SUMMARY',
  }
}

function trade(account: string, s: keyof typeof security | 'EURUSD', t: Attrs): Attrs {
  const sec = s === 'EURUSD'
    ? { conid: '100000009', isin: '', symbol: 'EUR.USD', description: 'EUR.USD', listingExchange: '' }
    : security[s]
  return {
    accountId: account, currency: t.currency ?? BASE, fxRateToBase: t.fxRateToBase ?? '1',
    assetCategory: t.assetCategory ?? 'STK', subCategory: t.subCategory ?? subCategory[s], symbol: sec.symbol, description: sec.description,
    conid: sec.conid, isin: sec.isin, listingExchange: sec.listingExchange,
    transactionID: t.transactionID!, tradeID: t.tradeID!, ibExecID: t.ibExecID!,
    dateTime: t.dateTime!, tradeDate: t.dateTime!.slice(0, 8), buySell: t.buySell!,
    quantity: t.quantity!, tradePrice: t.tradePrice!, proceeds: t.proceeds!,
    ibCommission: t.ibCommission!, ibCommissionCurrency: t.currency ?? BASE, netCash: t.netCash!,
    notes: t.notes ?? '', openCloseIndicator: t.openCloseIndicator ?? (s === 'EURUSD' ? '' : t.buySell === 'BUY' ? 'O' : 'C'),
    transactionType: 'ExchTrade', levelOfDetail: 'EXECUTION',
  }
}

/** `levelOfDetail: 'none'` leaves the attribute out, as an older report does. */
function cashTx(account: string, c: Attrs): Attrs {
  const row: Attrs = {
    accountId: account, currency: c.currency ?? BASE, fxRateToBase: c.fxRateToBase ?? '1',
    assetCategory: c.assetCategory ?? '', symbol: c.symbol ?? '', description: c.description!,
    conid: c.conid ?? '', isin: c.isin ?? '', dateTime: c.dateTime!, settleDate: c.dateTime!.slice(0, 8),
    reportDate: c.dateTime!.slice(0, 8), amount: c.amount!, type: c.type!,
    transactionID: c.transactionID!, actionID: c.actionID ?? '', levelOfDetail: c.levelOfDetail ?? 'DETAIL',
  }
  if (row.levelOfDetail === 'none') delete row.levelOfDetail
  return row
}

const A1 = 'U0000001'
const A2 = 'U0000002'
const EUR = { currency: 'EUR', fxRateToBase: '1.0850' }

const ACCOUNTS: Account[] = [
  {
    id: A1,
    alias: 'Family brokerage',
    customerType: 'Individual',
    positions: [
      position(A1, 'ACME', { position: '10', markPrice: '151.4', positionValue: '1514', costBasisMoney: '1503.00' }),
      position(A1, 'GLBX', { position: '25.5', markPrice: '80.10', positionValue: '2042.55', costBasisMoney: '1990.123456', subCategory: 'ETF' }),
    ],
    cash: [['BASE_SUMMARY', 316921], ['USD', 208421], ['EUR', 100000]],
    equity: { cash: 316921, stock: 350000, step: 1234 },
    trades: [
      trade(A1, 'ACME', { transactionID: '9000000101', tradeID: '8000000101', ibExecID: '0000a001.0001.01.01', dateTime: '20261103;101500', buySell: 'BUY', quantity: '4', tradePrice: '150.25', proceeds: '-601', ibCommission: '-0.4', netCash: '-601.4', notes: 'P' }),
      trade(A1, 'ACME', { transactionID: '9000000102', tradeID: '8000000102', ibExecID: '0000a001.0002.01.01', dateTime: '20261103;101501', buySell: 'BUY', quantity: '6', tradePrice: '150.25', proceeds: '-901.5', ibCommission: '-0.6', netCash: '-902.1', notes: 'P' }),
      trade(A1, 'GLBX', { transactionID: '9000000103', tradeID: '8000000103', ibExecID: '0000a001.0003.01.01', dateTime: '20261120;093000', buySell: 'BUY', quantity: '0.4994', tradePrice: '80.10', proceeds: '-40.00194', ibCommission: '0', netCash: '-40.00194', notes: 'R' }),
      trade(A1, 'EURUSD', { transactionID: '9000000104', tradeID: '8000000104', ibExecID: '0000a001.0004.01.01', dateTime: '20261110;140000', buySell: 'BUY', quantity: '1000', tradePrice: '1.0850', proceeds: '-1085', ibCommission: '-2', netCash: '-1087', assetCategory: 'CASH' }),
    ],
    cashTransactions: [
      cashTx(A1, { type: 'Deposits/Withdrawals', transactionID: '9000000201', dateTime: '20261102', amount: '5000', description: 'CASH RECEIPTS / ELECTRONIC FUND TRANSFERS' }),
      cashTx(A1, { type: 'Deposits/Withdrawals', transactionID: '9000000202', dateTime: '20261124', amount: '-1200', description: 'DISBURSEMENT INITIATED BY HOUSEHOLD' }),
      cashTx(A1, { type: 'Dividends', transactionID: '9000000203', actionID: '7000000001', dateTime: '20261116;202000', amount: '12.50', assetCategory: 'STK', ...security.ACME, description: 'ACME(US0000000101) CASH DIVIDEND USD 1.25 PER SHARE (Ordinary Dividend)' }),
      cashTx(A1, { type: 'Withholding Tax', transactionID: '9000000204', actionID: '7000000001', dateTime: '20261116;202000', amount: '-1.88', assetCategory: 'STK', ...security.ACME, description: 'ACME(US0000000101) CASH DIVIDEND USD 1.25 PER SHARE - US TAX' }),
      cashTx(A1, { type: 'Dividends', transactionID: '9000000205', actionID: '7000000002', dateTime: '20261120;202000', amount: '40.00194', assetCategory: 'STK', ...security.GLBX, description: 'GLBX(US0000000202) CASH DIVIDEND USD 1.5687 PER SHARE (Ordinary Dividend)' }),
      cashTx(A1, { type: 'Broker Interest Received', transactionID: '9000000206', dateTime: '20261103', amount: '3.21', description: 'USD CREDIT INT FOR OCT-2026' }),
      cashTx(A1, { type: 'Broker Interest Paid', transactionID: '9000000207', dateTime: '20261103', amount: '-0.45', ...EUR, description: 'EUR DEBIT INT FOR OCT-2026' }),
    ],
  },
  {
    id: A2,
    alias: '',
    customerType: 'Individual',
    positions: [
      position(A2, 'INIT', { position: '30', markPrice: '42.15', positionValue: '1264.5', costBasisMoney: '1230.00', ...EUR }),
      position(A2, 'ACMEC', { position: '1', markPrice: '3.2', positionValue: '320', costBasisMoney: '290.65', assetCategory: 'OPT', subCategory: 'C' }),
    ],
    cash: [['BASE_SUMMARY', 85000], ['USD', 85000], ['EUR', 0]],
    equity: { cash: 85000, stock: 160000, step: -321 },
    trades: [
      trade(A2, 'INIT', { transactionID: '9000000301', tradeID: '8000000301', ibExecID: '0000b001.0001.01.01', dateTime: '20261105;091500', buySell: 'BUY', quantity: '30', tradePrice: '41', proceeds: '-1230', ibCommission: '-1.25', netCash: '-1231.25', ...EUR }),
    ],
    cashTransactions: [
      cashTx(A2, { type: 'Deposits/Withdrawals', transactionID: '9000000401', dateTime: '20261104', amount: '1250', ...EUR, description: 'CASH RECEIPTS / ELECTRONIC FUND TRANSFERS' }),
      cashTx(A2, { type: 'Dividends', transactionID: '9000000402', actionID: '7000000003', dateTime: '20261125;202000', amount: '15.00', ...EUR, assetCategory: 'STK', ...security.INIT, description: 'INIT(DE0000000303) CASH DIVIDEND EUR 0.50 PER SHARE (Ordinary Dividend)' }),
      cashTx(A2, { type: 'Withholding Tax', transactionID: '9000000403', actionID: '7000000003', dateTime: '20261125;202000', amount: '-3.96', ...EUR, assetCategory: 'STK', ...security.INIT, description: 'INIT(DE0000000303) CASH DIVIDEND EUR 0.50 PER SHARE - DE TAX' }),
      cashTx(A2, { type: 'Broker Interest Received', transactionID: '9000000404', dateTime: '20261103', amount: '0.07', description: 'USD CREDIT INT FOR OCT-2026' }),
    ],
  },
]

function equityRows(a: Account): string[] {
  const days = weekdays()
  return days.map((day, i) => {
    const cash = a.equity.cash
    const stock = a.equity.stock + i * a.equity.step
    const dividendAccruals = i === days.length - 1 ? 375 : 0
    const interestAccruals = 42
    return row('EquitySummaryByReportDateInBase', {
      accountId: a.id, currency: BASE, reportDate: day, cash: money(cash), stock: money(stock),
      dividendAccruals: money(dividendAccruals), interestAccruals: money(interestAccruals),
      total: money(cash + stock + dividendAccruals + interestAccruals),
    })
  })
}

function statement(a: Account, opts: BuildOptions): string[] {
  const omit = new Set(opts.omit ?? [])
  const empty = new Set(opts.empty ?? [])
  const section = (name: Section, rows: () => string[]): string[] => {
    if (omit.has(name)) return []
    if (empty.has(name)) return [`<${name} />`]
    return [`<${name}>`, ...rows(), `</${name}>`]
  }
  const from = opts.period?.from ?? FROM, to = opts.period?.to ?? TO, period = opts.period ? '' : 'LastMonth'
  const lines = [`<FlexStatement accountId="${a.id}" fromDate="${from}" toDate="${to}" period="${period}" whenGenerated="20261201;083000">`]
  if (!omit.has('AccountInformation')) {
    lines.push(empty.has('AccountInformation')
      ? '<AccountInformation />'
      : row('AccountInformation', { accountId: a.id, acctAlias: a.alias, currency: BASE, customerType: a.customerType }))
  }
  lines.push(
    ...section('EquitySummaryInBase', () => equityRows(a)),
    ...section('CashReport', () => a.cash.map(([currency, cents]) => row('CashReportCurrency', {
      accountId: a.id, currency, levelOfDetail: currency === 'BASE_SUMMARY' ? 'BaseCurrency' : 'Currency', endingCash: money(cents),
    }))),
    ...section('OpenPositions', () => [...a.positions, ...(opts.extraPositions?.[a.id] ?? []).map((p) => ({
      ...position(a.id, 'ACME', { position: '1', markPrice: '1', positionValue: '1', costBasisMoney: '1' }), ...p,
    }))].map((p) => row('OpenPosition', p))),
    ...section('Trades', () => a.trades.map((t) => row('Trade', t))),
    ...section('CashTransactions', () => [...a.cashTransactions, ...(opts.extraCashTransactions?.[a.id] ?? []).map((c) => cashTx(a.id, c))]
      .map((c) => row('CashTransaction', c))),
    '</FlexStatement>',
  )
  return lines
}

const accounts = (opts: BuildOptions): Account[] =>
  opts.accounts ? opts.accounts.map((id) => ACCOUNTS.find((a) => a.id === id)!).filter(Boolean) : ACCOUNTS

/** The report, as the Flex Web Service sends it: one element a line. */
export function buildReport(opts: BuildOptions = {}): string {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<FlexQueryResponse queryName="Goaldy" type="AF">',
    `<FlexStatements count="${accounts(opts).length}">`,
    ...accounts(opts).flatMap((a) => statement(a, opts)),
    '</FlexStatements>',
    '</FlexQueryResponse>',
    '',
  ].join('\n')
}
