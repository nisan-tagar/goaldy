/**
 * The sample's provider: no sign-in, one account, and a sync that writes one fixed trade and one
 * value point to each connected account, dated the account's History from, so both always fall
 * inside the window Goaldy allows. Every figure is invented.
 */
import type { ProviderAccount, SyncProvider } from '@goaldy/sdk/plugin'

export const ACCOUNTS: ProviderAccount[] = [
  { externalId: 'S1', name: 'Sample brokerage', institution: 'Sample', kind: 'investment', currencies: ['USD'], offers: [] },
]

export const provider: SyncProvider = {
  async check() {
    return { ok: true }
  },
  async discover() {
    return ACCOUNTS
  },
  async sync(ctx) {
    const perAccount = []
    for (const account of ctx.accounts) {
      ctx.progress(`Writing to ${account.externalId}`)
      await ctx.goaldy.postTrade(account.accountId, {
        kind: 'buy', date: account.historyFrom, symbol: 'SMPL', name: 'Sample Index Fund',
        quantity: 2, price: 250, externalId: `${account.externalId}-T1`,
      })
      await ctx.goaldy.putValuations(account.accountId, [{ asOfDate: account.historyFrom, value: 1234.5 }])
      perAccount.push({ externalId: account.externalId, counts: { trades: 1, valuations: 1 }, warnings: [] })
    }
    return { perAccount, accounts: ACCOUNTS }
  },
}
