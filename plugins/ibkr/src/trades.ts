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
 * - A cancellation (`BUY (Ca.)`) and the one execution it matches are both left out (`cancelled`).
 * - A conversion (`CASH`) is one `fx` row: the base currency's leg, signed, commission included.
 *   A conversion between two other currencies has no such leg and is left out with a warning.
 */
import type { TradeRequest } from '@goaldy/sdk'
import { baseCurrencyOf } from './accounts.ts'
import { planned, type PlannedTrade } from './fingerprint.ts'
import { convertSum, decimal, decimalText, fitsGoaldyQuantity, product, QUANTITY_DECIMALS } from './money.ts'
import { ONE, type Exact, type FlexStatement, type Trade } from './report.ts'
import { msg, type Msg } from './messages.ts'
import { leftOut, securityKind } from './securities.ts'

export interface PlannedTrades {
  trades: PlannedTrade[]
  warnings: Msg[]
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

/** A cancellation row: `BUY (Ca.)` or `SELL (Ca.)`. */
const CANCEL = /^(BUY|SELL)\s*\(Ca\.?\)$/i

/**
 * The trades a cancellation row takes back: the one execution of the same `tradeID`, security and
 * size that is not itself a cancellation. Both rows are then left out, so a trade written before
 * is taken back by the corrections (it is no longer planned). NOT VERIFIED against a real
 * cancellation: one that matches no single execution stays a warning.
 */
function cancelled(trades: Trade[]): { pairs: Map<Trade, Trade>; lone: Set<Trade> } {
  const pairs = new Map<Trade, Trade>()
  const lone = new Set<Trade>()
  for (const c of trades) {
    if (!CANCEL.test(c.buySell)) continue
    const matches = trades.filter((t) => side(t) !== null && !pairs.has(t) && t.tradeID !== '' && t.tradeID === c.tradeID
      && t.conid === c.conid && abs(t.quantity) === abs(c.quantity))
    if (matches.length === 1) { pairs.set(matches[0]!, c); pairs.set(c, matches[0]!) } else lone.add(c)
  }
  return { pairs, lone }
}

export function tradesFor(statement: FlexStatement, from: string): PlannedTrades {
  const base = baseCurrencyOf(statement)
  const trades: PlannedTrade[] = []
  const warnings: Msg[] = []
  const { pairs } = cancelled(statement.trades)

  for (const t of statement.trades) {
    if (t.tradeDate < from) continue
    const kind = side(t)
    /** The trade's values in every warning about it: "ACME trade 9000000101 on 2026-11-20". */
    const what = { symbol: t.symbol, id: t.transactionID, date: t.tradeDate }
    const cancel = pairs.get(t)
    if (cancel !== undefined) {
      if (side(t) !== null) warnings.push(msg('trade_cancelled', { ...what, by: cancel.transactionID }))
      continue
    }
    if (kind === null) { warnings.push(msg('trade_marked', { ...what, marked: t.buySell })); continue }
    if (t.quantity === 0n) continue
    const rate = commissionRate(t, base)
    if (rate === null) {
      warnings.push(msg('trade_commission_currency', { ...what, commission: t.ibCommissionCurrency, currency: t.currency, base }))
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
      if (leg === null) { warnings.push(msg('conversion_no_base_leg', { ...what, base })); continue }
      const amount = convertSum([leg, commission], base)
      if (amount === 0) { warnings.push(msg('conversion_too_small', { ...what, base })); continue }
      trades.push(planned({
        kind: 'fx', date: t.tradeDate, externalId: t.transactionID, amount,
        note: `${kind === 'buy' ? 'Buy' : 'Sell'} ${decimalText(abs(t.quantity))} ${t.symbol} at ${decimalText(t.tradePrice)}`,
      }, t.symbol))
      continue
    }

    const securityKindOf = securityKind(t.assetCategory, t.subCategory)
    if (securityKindOf === null) { warnings.push(leftOut(t.symbol, t.assetCategory)); continue }
    if (kind === 'sell' && codes(t).includes('O')) { warnings.push(msg('trade_short_sale', what)); continue }
    if (kind === 'buy' && codes(t).includes('C')) { warnings.push(msg('trade_covers_short', what)); continue }
    if (!fitsGoaldyQuantity(t.quantity)) {
      warnings.push(msg('trade_too_precise', { ...what, quantity: decimalText(abs(t.quantity)), decimals: QUANTITY_DECIMALS }))
      continue
    }
    const fees = -t.ibCommission
    if (fees < 0n) warnings.push(msg('trade_rebate', { ...what, amount: decimalText(-fees), currency: t.ibCommissionCurrency }))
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
