/**
 * check, discover and sync. Each gets `ctx`: the connection's settings (the token among them, for
 * this job only), the connected accounts, the client that writes to Goaldy and `ctx.signal`.
 */
import { PluginError, type SyncContext, type SyncProvider } from '@goaldy/sdk/plugin'
import { listAccounts, listBalances } from './api.ts'

function tokenOf(ctx: SyncContext): string {
  const token = ctx.settings.token
  if (typeof token !== 'string' || token === '') throw new PluginError('sign-in', 'Enter the API token.')
  return token
}

export const provider: SyncProvider = {
  async check(ctx) {
    await listAccounts(tokenOf(ctx), ctx.signal)
    return { ok: true }
  },

  async discover(ctx) {
    return listAccounts(tokenOf(ctx), ctx.signal)
  },

  async sync(ctx) {
    const token = tokenOf(ctx)
    const accounts = await listAccounts(token, ctx.signal)
    const balances = await listBalances(token, ctx.signal)
    const perAccount = []
    for (const link of ctx.accounts) {
      // Write only to connected accounts, and nothing dated before the account's History from.
      const rows = balances
        .filter((b) => b.externalId === link.externalId && b.asOf >= link.historyFrom)
        .map((b) => ({ asOfDate: b.asOf, value: b.value }))
      if (rows.length > 0) await ctx.goaldy.putValuations(link.accountId, rows)
      // A key from locales/<lang>.json "messages": Goaldy shows it in the household's language.
      else ctx.warn('no_balance', { account: link.externalId }, { account: link.externalId })
      perAccount.push({ externalId: link.externalId, counts: { valuations: rows.length }, warnings: [] })
    }
    return { perAccount, accounts }
  },
}
