/**
 * The sign-in budget, the plugin's own bank-safety rule: at most three sign-ins in 24 hours, and
 * at most two in any five minutes, so the first sync may follow finding the accounts. It counts `ctx.sync.recentStarts`, every job of the connection that
 * started in the last 24 hours (a check, a discover or a sync all reach the bank), this one left
 * out. It runs before any session opens.
 */

export const SIGN_INS_PER_DAY = 3
export const SIGN_IN_GAP_MINUTES = 5
export const SIGN_INS_PER_GAP = 2

const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE

/** null: the job may sign in; else the instant it may. An unreadable start counts as now. */
export function budgetRefusal(recentStarts: readonly string[], now: Date): { after: string } | null {
  const at = now.getTime()
  const starts = recentStarts
    .map((s) => {
      const t = typeof s === 'string' ? Date.parse(s) : Number.NaN
      return Number.isFinite(t) ? t : at
    })
    .filter((t) => t > at - DAY)
    .sort((a, b) => b - a)
  let until = -Infinity
  if (starts.length >= SIGN_INS_PER_DAY) until = starts[SIGN_INS_PER_DAY - 1]! + DAY
  if (starts.length >= SIGN_INS_PER_GAP) until = Math.max(until, starts[SIGN_INS_PER_GAP - 1]! + SIGN_IN_GAP_MINUTES * MINUTE)
  return until > at ? { after: new Date(until).toISOString() } : null
}
