/**
 * Past month-end values of one account, from `EquitySummaryByReportDateInBase`. Pure.
 *
 * One point per month: the last day the report has for it, never before History from. The
 * statement's own month gives none (it has not ended, and the statement writes its own value);
 * so neither does the statement's date. The value is the broker's total less accrued dividends and
 * interest, as the statement's, in the base currency, rounded once.
 */
import type { FeedValuation } from '@goaldy/sdk'
import { toMajor, type EquityDay } from './report.ts'

export function monthEnds(days: EquityDay[], from: string, statementDate: string, base: string): FeedValuation[] {
  const statementMonth = statementDate.slice(0, 7)
  const last = new Map<string, EquityDay>()
  for (const d of days) {
    const month = d.reportDate.slice(0, 7)
    if (month >= statementMonth) continue
    const seen = last.get(month)
    if (seen === undefined || d.reportDate > seen.reportDate) last.set(month, d)
  }
  return [...last.values()]
    .filter((d) => d.reportDate >= from)
    .sort((a, b) => (a.reportDate < b.reportDate ? -1 : 1))
    .map((d) => ({
      asOfDate: d.reportDate,
      value: toMajor(d.total - (d.dividendAccruals ?? 0n) - (d.interestAccruals ?? 0n), base),
      currency: base,
    }))
}
