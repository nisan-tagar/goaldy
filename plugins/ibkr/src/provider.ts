/**
 * check, discover and sync.
 *
 * A sync is `syncAll` (`sync.ts`): the query's own period, and for an account still backfilling,
 * spans of at most 365 days from its History from, written one at a time. Every request is paced
 * to one a second and ten a minute, and every fetch carries `ctx.signal`.
 */
import { PluginError, type SyncContext, type SyncProvider } from '@goaldy/sdk/plugin'
import { accountsOf } from './accounts.ts'
import { fetchReport, makePacer, sleep, type Pace, type Wait } from './flex.ts'
import { parseReport, type FlexReport } from './report.ts'
import { BACKFILL_BUDGET_MS, syncAll } from './sync.ts'

export interface ProviderDeps {
  /** Stands in for the global fetch in tests. */
  fetch?: typeof globalThis.fetch | undefined
  /** Stands in for the timer in tests. */
  wait?: Wait | undefined
  /** Stands in for the clock in tests (milliseconds since the epoch). */
  now?: (() => number) | undefined
  /** How long a sync keeps starting backfill spans, in milliseconds. */
  budgetMs?: number | undefined
}

/** The token and query ID, or a sign-in failure naming the one missing. Never echoes a value. */
function credentials(ctx: SyncContext): { token: string; queryId: string } {
  const text = (id: string) => { const v = ctx.settings[id]; return typeof v === 'string' ? v.trim() : '' }
  const token = text('token'), queryId = text('queryId')
  if (token === '') throw new PluginError('sign-in', 'The Flex Web Service token is not set.')
  if (queryId === '') throw new PluginError('sign-in', 'The Flex Query ID is not set.')
  return { token, queryId }
}

export function makeProvider(deps: ProviderDeps = {}): SyncProvider {
  const wait = deps.wait ?? sleep
  const now = deps.now ?? Date.now

  /** One report: the query's own period, or a date range. */
  const report = async (ctx: SyncContext, pace: Pace, range?: { from: string; to: string }): Promise<FlexReport> => {
    const { token, queryId } = credentials(ctx)
    return parseReport(await fetchReport({ token, queryId, ...range, signal: ctx.signal, fetch: deps.fetch, wait, pace }))
  }

  return {
    async check(ctx) {
      await report(ctx, makePacer(wait, now))
      const expires = ctx.settings.tokenExpires
      return typeof expires === 'string' && expires.trim() !== '' ? { ok: true, expires: expires.trim() } : { ok: true }
    },

    async discover(ctx) {
      return accountsOf(await report(ctx, makePacer(wait, now)))
    },

    async sync(ctx) {
      credentials(ctx)
      const pace = makePacer(wait, now)
      return syncAll(ctx, { fetch: (range) => report(ctx, pace, range), now, budgetMs: deps.budgetMs ?? BACKFILL_BUDGET_MS })
    },
  }
}

export const provider = makeProvider()
