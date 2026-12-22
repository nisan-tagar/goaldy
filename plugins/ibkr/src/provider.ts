/**
 * check, discover and sync. `sync` is not built yet (task 12 of the plan in CLAUDE.md): until then
 * it fails as a plugin error, so nothing is written.
 */
import { PluginError, type SyncContext, type SyncProvider } from '@goaldy/sdk/plugin'
import { accountsOf } from './accounts.ts'
import { fetchReport, type Wait } from './flex.ts'
import { parseReport, type FlexReport } from './report.ts'

export interface ProviderDeps {
  /** Stands in for the global fetch in tests. */
  fetch?: typeof globalThis.fetch | undefined
  /** Stands in for the timer in tests. */
  wait?: Wait | undefined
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
  /** One report with the query's own period. */
  const report = async (ctx: SyncContext): Promise<FlexReport> => {
    const { token, queryId } = credentials(ctx)
    return parseReport(await fetchReport({ token, queryId, signal: ctx.signal, fetch: deps.fetch, wait: deps.wait }))
  }

  return {
    async check(ctx) {
      await report(ctx)
      const expires = ctx.settings.tokenExpires
      return typeof expires === 'string' && expires.trim() !== '' ? { ok: true, expires: expires.trim() } : { ok: true }
    },
    async discover(ctx) {
      return accountsOf(await report(ctx))
    },
    async sync() {
      throw new PluginError('plugin-error', 'This version of the Interactive Brokers plugin cannot sync yet.')
    },
  }
}

export const provider = makeProvider()
