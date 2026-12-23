/**
 * Which of the broker's securities the plugin writes, and as what kind. Stocks, ETFs and funds
 * only: an option, bond, future or anything else is left out with a warning naming its symbol.
 */
import type { SecurityKind } from '@goaldy/sdk'
import { msg, type Msg } from './messages.ts'

/** The Goaldy kind of a security, or null when the plugin leaves it out. */
export function securityKind(assetCategory: string, subCategory: string): SecurityKind | null {
  if (assetCategory === 'STK') return subCategory.toUpperCase() === 'ETF' ? 'etf' : 'stock'
  if (assetCategory === 'FUND') return 'mutual_fund'
  return null
}

/** The message key for each asset category the plugin leaves out; any other names its code. */
const CATEGORY: Record<string, string> = {
  OPT: 'left_out_option', FOP: 'left_out_future_option', FUT: 'left_out_future', BOND: 'left_out_bond',
  BILL: 'left_out_bill', WAR: 'left_out_warrant', CFD: 'left_out_cfd', CRYPTO: 'left_out_crypto',
  CMDTY: 'left_out_commodity', IOPT: 'left_out_structured',
}

/** The warning for a security left out: "ACME 261218C00200000 is an option: left out." */
export function leftOut(symbol: string, assetCategory: string): Msg {
  const key = CATEGORY[assetCategory]
  return key !== undefined ? msg(key, { symbol }) : msg('left_out_category', { symbol, category: assetCategory })
}
