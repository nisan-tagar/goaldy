/**
 * Which of the broker's securities the plugin writes, and as what kind. Stocks, ETFs and funds
 * only: an option, bond, future or anything else is left out with a warning naming its symbol.
 */
import type { SecurityKind } from '@goaldy/sdk'

/** The Goaldy kind of a security, or null when the plugin leaves it out. */
export function securityKind(assetCategory: string, subCategory: string): SecurityKind | null {
  if (assetCategory === 'STK') return subCategory.toUpperCase() === 'ETF' ? 'etf' : 'stock'
  if (assetCategory === 'FUND') return 'mutual_fund'
  return null
}

const CATEGORY: Record<string, string> = {
  OPT: 'an option', FOP: 'an option on a future', FUT: 'a future', BOND: 'a bond', BILL: 'a bill', WAR: 'a warrant',
  CFD: 'a CFD', CRYPTO: 'crypto', CMDTY: 'a commodity', IOPT: 'a structured product',
}

/** The warning for a security left out: "ACME 261218C00200000 is an option: left out." */
export function leftOut(symbol: string, assetCategory: string): string {
  return `${symbol} is ${CATEGORY[assetCategory] ?? `of category ${assetCategory}`}: left out.`
}
