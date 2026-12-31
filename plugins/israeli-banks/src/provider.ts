/** The provider: `check` validates only, `discover` signs in once, `sync` is `syncJob`. */
import type { SyncProvider } from '@goaldy/sdk/plugin'
import { toProviderAccount } from './accounts.ts'
import { addDays, jerusalemDay } from './dates.ts'
import { signInAndScrape, type Deps } from './scrape.ts'
import { readSettings } from './settings.ts'
import { syncJob } from './sync.ts'

/** How far back discover reads: enough to list the accounts (measured in the spike). */
export const DISCOVER_DAYS = 3

export function makeProvider(deps: Deps): SyncProvider {
  return {
    // With check: 'discover' Goaldy never runs this; it validates and never signs in.
    async check(ctx) {
      readSettings(ctx.settings)
      return { ok: true }
    },
    async discover(ctx) {
      const s = readSettings(ctx.settings)
      const start = addDays(jerusalemDay(deps.now()), -DISCOVER_DAYS)
      const accounts = await signInAndScrape(ctx, s, start, deps)
      return accounts.map((a) => toProviderAccount(s.institution, a))
    },
    sync: (ctx) => syncJob(ctx, deps),
  }
}
