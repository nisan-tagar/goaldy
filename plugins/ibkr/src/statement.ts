/**
 * The statement of one account: what the broker reports on the statement's last day. Pure.
 * Positions and their prices are in each security's own currency; cash is one line per currency;
 * the broker's total is in the base currency, without accrued dividends and interest.
 */
import type { StatementPosition, StatementRequest } from '@goaldy/sdk'
import { baseCurrencyOf } from './accounts.ts'
import { quantity } from './money.ts'
import { toMajor, type FlexStatement } from './report.ts'
import { leftOut, securityKind } from './securities.ts'

export interface PlannedStatement {
  request: StatementRequest
  warnings: string[]
}

export function statementFor(statement: FlexStatement): PlannedStatement {
  const base = baseCurrencyOf(statement)
  const warnings: string[] = []
  const positions: StatementPosition[] = []
  for (const p of statement.positions) {
    const kind = securityKind(p.assetCategory, p.subCategory)
    if (kind === null) { warnings.push(leftOut(p.symbol, p.assetCategory)); continue }
    if (p.position < 0n || p.side.toLowerCase() === 'short') { warnings.push(`${p.symbol} is a short position: left out.`); continue }
    if (p.position === 0n) continue
    positions.push({
      symbol: p.symbol,
      ...(p.isin ? { isin: p.isin } : {}),
      ...(p.conid ? { externalId: p.conid } : {}),
      quantity: quantity(p.position),
      price: toMajor(p.markPrice, p.currency),
      ...(p.costBasisMoney !== null ? { cost: toMajor(p.costBasisMoney, p.currency) } : {}),
      ...(p.description ? { name: p.description } : {}),
      currency: p.currency,
      kind,
    })
  }

  const cash = statement.cash
    .filter((c) => c.currency !== 'BASE_SUMMARY')
    .map((c) => ({ currency: c.currency, amount: toMajor(c.endingCash, c.currency) }))

  const last = statement.equity.reduce<FlexStatement['equity'][number] | null>(
    (latest, day) => (latest === null || day.reportDate > latest.reportDate ? day : latest), null)
  const request: StatementRequest = { date: statement.to, positions, cash }
  if (last) {
    const total = last.total - (last.dividendAccruals ?? 0n) - (last.interestAccruals ?? 0n)
    request.reportedTotal = { amount: toMajor(total, base), currency: base }
  }
  return { request, warnings }
}
