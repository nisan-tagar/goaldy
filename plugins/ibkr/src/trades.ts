/**
 * Trades and currency conversions of one account, as trade requests in the base currency. Pure.
 *
 * - Each execution (`P` partials included) is its own trade under its `transactionID`.
 * - A dividend reinvestment (`R`) is an ordinary buy; its dividend is logged as a dividend.
 * - The commission is the request's `fees` (the trade route has no amount for a buy or sell: it
 *   moves price × shares, plus the fees on a buy and less them on a sale).
 * - Price and fees are in the base currency: the trade currency's values times `fxRateToBase`.
 *   The price keeps every digit (Goaldy rounds it); the fees are money, rounded once.
 * - A short sale (a SELL that opens) and a buy to cover (a BUY that closes) are left out with a
 *   warning, as a short position is.
 * - A quantity with more decimals than Goaldy holds is left out with a warning, never cut.
 * - A conversion (`CASH`) is one `fx` row: the base currency's leg, signed, commission included.
 *   A conversion between two other currencies has no such leg and is left out with a warning.
 */
import type { TradeRequest } from '@goaldy/sdk'
import { baseCurrencyOf } from './accounts.ts'
import { planned, type PlannedTrade } from './fingerprint.ts'
import { convertSum, decimal, decimalText, fitsGoaldyQuantity, product, QUANTITY_DECIMALS } from './money.ts'
import { ONE, type Exact, type FlexStatement, type Trade } from './report.ts'
import { leftOut, securityKind } from './securities.ts'

export interface PlannedTrades {
  trades: PlannedTrade[]
  warnings: string[]
}

const abs = (v: Exact): Exact => (v < 0n ? -v : v)
const side = (t: Trade): 'buy' | 'sell' | null => (t.buySell === 'BUY' ? 'buy' : t.buySell === 'SELL' ? 'sell' : null)
/** The indicator's codes: `C;O` is both. */
const codes = (t: Trade): string[] => t.openCloseIndicator.split(';').map((c) => c.trim().toUpperCase())

/** The commission's rate to the base currency, or null when it is in a currency the row gives no rate for. */
function commissionRate(t: Trade, base: string): Exact | null {
  if (t.ibCommissionCurrency === base) return ONE
  if (t.ibCommissionCurrency === t.currency) return t.fxRateToBase
  return null
}

export function tradesFor(statement: FlexStatement, from: string): PlannedTrades {
  const base = baseCurrencyOf(statement)
  const trades: PlannedTrade[] = []
  const warnings: string[] = []

  for (const t of statement.trades) {
    if (t.tradeDate < from) continue
    const kind = side(t)
    const what = `${t.symbol} trade ${t.transactionID} on ${t.tradeDate}`
    if (kind === null) { warnings.push(`${what} is marked "${t.buySell}": left out.`); continue }
    if (t.quantity === 0n) continue
    const rate = commissionRate(t, base)
    if (rate === null) {
      warnings.push(`${what} has its commission in ${t.ibCommissionCurrency}, neither the trade's currency (${t.currency}) nor ${base}, and the report gives no rate for it: left out.`)
      continue
    }
    const commission: readonly [Exact, Exact] = [t.ibCommission, rate]

    if (t.assetCategory === 'CASH') {
      const [first, second] = t.symbol.split('.')
      const shares = kind === 'buy' ? abs(t.quantity) : -abs(t.quantity)
      // The base currency's leg: the proceeds when it is the quoted currency, the quantity when it is the bought or sold one.
      const leg: readonly [Exact, Exact] | null = second === base && t.currency === base ? [t.proceeds, ONE]
        : first === base ? [shares, ONE]
        : null
      if (leg === null) { warnings.push(`${what} converts between two currencies other than ${base}: left out.`); continue }
      const amount = convertSum([leg, commission], base)
      if (amount === 0) { warnings.push(`${what} moves less than one minor unit of ${base}: not logged.`); continue }
      trades.push(planned({
        kind: 'fx', date: t.tradeDate, externalId: t.transactionID, amount,
        note: `${kind === 'buy' ? 'Buy' : 'Sell'} ${decimalText(abs(t.quantity))} ${t.symbol} at ${decimalText(t.tradePrice)}`,
      }))
      continue
    }

    const securityKindOf = securityKind(t.assetCategory, t.subCategory)
    if (securityKindOf === null) { warnings.push(leftOut(t.symbol, t.assetCategory)); continue }
    if (kind === 'sell' && codes(t).includes('O')) { warnings.push(`${what} is a short sale: left out.`); continue }
    if (kind === 'buy' && codes(t).includes('C')) { warnings.push(`${what} covers a short sale: left out.`); continue }
    if (!fitsGoaldyQuantity(t.quantity)) {
      warnings.push(`${what}: ${decimalText(abs(t.quantity))} shares has more than the ${QUANTITY_DECIMALS} decimals Goaldy holds: left out.`)
      continue
    }
    const fees = -t.ibCommission
    if (fees < 0n) warnings.push(`${what} has a commission rebate of ${decimalText(-fees)} ${t.ibCommissionCurrency}: not logged.`)
    const request: TradeRequest & { externalId: string } = {
      kind, date: t.tradeDate, externalId: t.transactionID,
      symbol: t.symbol,
      ...(t.isin ? { isin: t.isin } : {}),
      ...(t.conid ? { securityExternalId: t.conid } : {}),
      ...(t.description ? { name: t.description } : {}),
      currency: t.currency,
      securityKind: securityKindOf,
      quantity: decimal(abs(t.quantity)),
      price: product(t.tradePrice, t.fxRateToBase),
      fees: fees > 0n ? convertSum([[fees, rate]], base) : 0,
      ...(t.notes.includes('R') ? { note: 'Dividend reinvestment' } : {}),
    }
    trades.push(planned(request))
  }
  return { trades, warnings }
}
