/**
 * Library transactions to Goaldy rows, exactly as Moneyman's web-post wrote them, so a row gives
 * the natural key (date, amount, currency, description) Moneyman's row gave. No `externalId`.
 * `test/moneyman.ts` restates Moneyman's mapping, and `test/rows.test.ts` compares the keys.
 */
import { FEED_TRANSACTIONS_MAX, type FeedTransaction } from '@goaldy/sdk'
import type { Transaction } from 'israeli-bank-scrapers-core/lib/transactions.js'
import { jerusalemDay } from './dates.ts'

const SYMBOLS: Record<string, string> = { $: 'USD', '€': 'EUR', '₪': 'ILS', NIS: 'ILS' }

/** Moneyman's `normalizeCurrency`: a symbol to its code, then upper case; '' is no currency. */
export function normalizeCurrency(c: string | undefined): string | undefined {
  if (!c) return undefined
  return (SYMBOLS[c] ?? c).toUpperCase()
}

const ALIASES: Record<string, string> = { NIS: 'ILS', RMB: 'CNY' }
const KNOWN = new Set(Intl.supportedValuesOf('currency'))

/**
 * The code Goaldy stored for Moneyman's currency (its `normalizeCurrencyCode`): trimmed,
 * upper-cased, NIS and RMB mapped, only a code it knows. Undefined: the account's currency.
 */
export function feedCurrency(c: string | undefined): string | undefined {
  if (c === undefined) return undefined
  const up = c.trim().toUpperCase()
  const code = ALIASES[up] ?? up
  return KNOWN.has(code) ? code : undefined
}

/** The feed route's bounds: one row over them fails its whole batch, so such a row is never sent. */
export const DESCRIPTION_MAX = 500
export const NOTE_MAX = 2000

export interface AccountRows {
  rows: FeedTransaction[]
  /** Not settled yet: not written. */
  pending: number
  /** A zero, null or non-finite amount: Goaldy refuses each, so none is sent. */
  zero: number
  /** A description over DESCRIPTION_MAX characters: not sent. */
  overLong: number
  /** Dated before the account's start. */
  beforeStart: number
}

export function accountRows(txns: Transaction[], accountId: string, from: string): AccountRows {
  const out: AccountRows = { rows: [], pending: 0, zero: 0, overLong: 0, beforeStart: 0 }
  for (const tx of txns) {
    if (tx.status !== 'completed') {
      out.pending++
      continue
    }
    const date = jerusalemDay(tx.date)
    if (date < from) {
      out.beforeStart++
      continue
    }
    const amount = tx.chargedAmount as number | null
    if (typeof amount !== 'number' || !Number.isFinite(amount) || amount === 0) {
      out.zero++
      continue
    }
    if (tx.description && tx.description.length > DESCRIPTION_MAX) {
      out.overLong++
      continue
    }
    const row: FeedTransaction = { accountId, date, amount }
    // Moneyman's choice (charged, else original), then Goaldy's normalising of it.
    const currency = feedCurrency(normalizeCurrency(tx.chargedCurrency) ?? normalizeCurrency(tx.originalCurrency))
    if (currency !== undefined) row.currency = currency
    if (tx.description) row.description = tx.description
    if (tx.memo !== undefined && tx.memo.trim() !== '' && tx.memo.length <= NOTE_MAX) row.note = tx.memo
    out.rows.push(row)
  }
  return out
}

/** Rows in batches of at most `max`, by day: a day never spans two batches, so a cut leaves whole days. */
export function dayBatches(rows: FeedTransaction[], max: number = FEED_TRANSACTIONS_MAX): FeedTransaction[][] {
  const byDay = new Map<string, FeedTransaction[]>()
  for (const row of rows) {
    const day = byDay.get(row.date)
    if (day) day.push(row)
    else byDay.set(row.date, [row])
  }
  const batches: FeedTransaction[][] = []
  let batch: FeedTransaction[] = []
  for (const date of [...byDay.keys()].sort()) {
    const day = byDay.get(date)!
    if (batch.length > 0 && batch.length + day.length > max) {
      batches.push(batch)
      batch = []
    }
    batch.push(...day)
  }
  if (batch.length > 0) batches.push(batch)
  return batches
}
