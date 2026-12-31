/**
 * The sync: one sign-in and one scrape from the earliest link's start, then each linked account's
 * settled rows from its own start, written in whole-day batches. An account the scrape lacks, or
 * one Goaldy refuses, fails alone; the others are written. No linked account: no sign-in at all.
 */
import { GoaldyApiError, type AccountOutcome } from '@goaldy/sdk'
import type { SyncContext, SyncOutcome } from '@goaldy/sdk/plugin'
import type { TransactionsAccount } from 'israeli-bank-scrapers-core/lib/transactions.js'
import { externalIdOf, toProviderAccount } from './accounts.ts'
import { addDays, jerusalemDay } from './dates.ts'
import { accountRows, dayBatches } from './rows.ts'
import { ReadTooLong, signInAndScrape, type Deps } from './scrape.ts'
import { readSettings } from './settings.ts'
import { earliestReadable, jobStart, linkKey, linkStart, nextState, readBackDays, readState, type SavedSync } from './window.ts'

/** Goaldy's default History from is the reach on the day it was saved: a few days later is no cap. */
export const HISTORY_CAP_GRACE_DAYS = 7

const later = (a: string, b: string): string => (a > b ? a : b)

export async function syncJob(ctx: SyncContext, deps: Deps): Promise<SyncOutcome> {
  const s = readSettings(ctx.settings)
  if (ctx.accounts.length === 0) return { perAccount: [], accounts: [] }
  const inst = s.institution
  const today = jerusalemDay(deps.now())
  const saved = readState(ctx.state)
  // Only the current links' records: a link no longer linked (or under another History from) is dropped.
  const kept: SavedSync = { v: 1, links: {} }
  for (const a of ctx.accounts) {
    const rec = saved.links[linkKey(a)]
    if (rec) kept.links[linkKey(a)] = rec
  }
  const readBack = readBackDays(ctx.sync, inst)
  const starts = ctx.accounts.map((a) => linkStart(a, kept, today, readBack, inst))
  const start = jobStart(starts, inst, today)

  let scraped: TransactionsAccount[]
  try {
    scraped = await signInAndScrape(ctx, s, start, deps)
  } catch (err) {
    if (!(err instanceof ReadTooLong)) throw err
    return readTooLong(ctx, kept, today, readBack, s.institution)
  }

  const floor = earliestReadable(inst, today)
  ctx.accounts.forEach((a, i) => {
    if (floor !== null && starts[i]! < addDays(floor, -HISTORY_CAP_GRACE_DAYS)) {
      ctx.warn('history_capped', { institution: inst.name, from: later(starts[i]!, start) }, { account: a.externalId })
    }
  })

  ctx.progress('Writing to Goaldy', undefined, 'writing')
  const byId = new Map(scraped.map((lib) => [externalIdOf(inst.id, lib.accountNumber), lib]))
  const perAccount: AccountOutcome[] = []
  const done: typeof ctx.accounts = []
  for (const [i, a] of ctx.accounts.entries()) {
    const lib = byId.get(a.externalId)
    if (lib === undefined) {
      ctx.warn('account_not_found', undefined, { account: a.externalId })
      perAccount.push({ externalId: a.externalId, counts: {}, warnings: [], error: 'provider-down' })
      continue
    }
    const r = accountRows(lib.txns, a.accountId, later(starts[i]!, start))
    const counts = { created: 0, unchanged: 0, pending_skipped: r.pending, zero_skipped: r.zero, refused: r.overLong, before_history: 0 }
    try {
      for (const batch of dayBatches(r.rows)) {
        const res = await ctx.goaldy.postTransactions(batch)
        counts.created += res.created
        counts.unchanged += res.unchanged
        counts.refused += res.errors.length
        counts.before_history += res.beforeHistory
      }
    } catch (err) {
      if (!(err instanceof GoaldyApiError)) throw err
      ctx.warn('goaldy_refused', { status: err.status }, { account: a.externalId })
      perAccount.push({ externalId: a.externalId, counts, warnings: [], error: 'plugin-error' })
      continue
    }
    if (counts.refused > 0) ctx.warn('rows_refused', { count: counts.refused }, { account: a.externalId })
    const outcome: AccountOutcome = { externalId: a.externalId, counts, warnings: [] }
    if (inst.kind === 'bank' && typeof lib.balance === 'number' && Number.isFinite(lib.balance)) {
      outcome.reportedBalance = { date: today, amount: lib.balance, currency: toProviderAccount(inst, lib).currencies[0]!, pendingSkipped: r.pending }
    }
    perAccount.push(outcome)
    done.push(a)
  }
  return {
    perAccount,
    accounts: scraped.map((lib) => toProviderAccount(inst, lib)),
    state: nextState(done, today, [], kept) as unknown as Record<string, unknown>,
  }
}

/**
 * The read passed the budget: nothing was written. A link never read through ends with the day
 * the next sync reads from, and is marked so that sync reads a year; the others keep their record.
 */
function readTooLong(ctx: SyncContext, kept: SavedSync, today: string, readBack: number, inst: ReturnType<typeof readSettings>['institution']): SyncOutcome {
  const fresh = ctx.accounts.filter((a) => kept.links[linkKey(a)]?.through === undefined)
  const state = nextState([], today, fresh, kept)
  const perAccount: AccountOutcome[] = ctx.accounts.map((a) => {
    if (fresh.includes(a)) ctx.warn('history_too_long', { institution: inst.name, from: linkStart(a, state, today, readBack, inst) }, { account: a.externalId })
    else ctx.warn('read_too_long', undefined, { account: a.externalId })
    return { externalId: a.externalId, counts: {}, warnings: [], error: 'provider-down' }
  })
  return { perAccount, accounts: [], state: state as unknown as Record<string, unknown> }
}
