/**
 * check, discover and sync.
 *
 * A sync fetches the report, then writes each linked account (`sync.ts`). An account's first
 * sync backfills from its History from: one report per span of at most 365 days, oldest first,
 * up to yesterday, every request paced to one a second and ten a minute. Later syncs fetch one
 * report with the query's own period. Every fetch carries `ctx.signal`.
 */
import { PluginError, type SyncContext, type SyncProvider } from '@goaldy/sdk/plugin'
import type { AccountOutcome } from '@goaldy/sdk'
import { accountsOf } from './accounts.ts'
import { addDays } from './corrections.ts'
import { fetchReport, makePacer, sleep, type Pace, type Wait } from './flex.ts'
import { parseReport, type FlexReport } from './report.ts'
import { needsBackfill, readState, requireSections, spans, syncAccount, type SavedSync } from './sync.ts'

export interface ProviderDeps {
  /** Stands in for the global fetch in tests. */
  fetch?: typeof globalThis.fetch | undefined
  /** Stands in for the timer in tests. */
  wait?: Wait | undefined
  /** Stands in for the clock in tests (milliseconds since the epoch). */
  now?: (() => number) | undefined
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
      const saved = readState(ctx.state)
      const yesterday = addDays(new Date(now()).toISOString().slice(0, 10), -1)
      const first = ctx.accounts.filter((a) => needsBackfill(saved, a))
      const from = first.map((a) => a.historyFrom).sort()[0]
      const ranges = from === undefined ? [] : spans(from, yesterday)

      const reports: FlexReport[] = []
      if (ranges.length === 0) {
        ctx.progress('Fetching the report')
        reports.push(await report(ctx, pace))
      } else {
        for (const [i, range] of ranges.entries()) {
          ctx.progress(`Fetching the report from ${range.from} to ${range.to} (${i + 1} of ${ranges.length})`)
          reports.push(await report(ctx, pace, range))
        }
      }

      requireSections(reports, ctx.accounts)

      const perAccount: AccountOutcome[] = []
      const next: SavedSync = { v: 1, accounts: {} }
      for (const link of ctx.accounts) {
        // A link with nothing to backfill reads only the latest report: the earlier spans were another link's.
        const mine = first.includes(link) ? reports : reports.slice(-1)
        const { outcome, state } = await syncAccount(ctx, link, mine, saved.accounts[link.externalId])
        perAccount.push(outcome)
        const keep = state ?? saved.accounts[link.externalId]
        if (keep !== undefined) next.accounts[link.externalId] = keep
      }

      const failed = perAccount.filter((a) => a.error !== undefined).length
      return {
        perAccount,
        accounts: accountsOf(reports.at(-1)!),
        state: { ...next },
        ...(failed > 0 ? { message: `${failed} of ${perAccount.length} linked account${perAccount.length === 1 ? '' : 's'} did not sync: see each account's warnings.` } : {}),
      }
    },
  }
}

export const provider = makeProvider()
