/**
 * Deposits and withdrawals of one account, as transfer rows for `POST /api/transactions`. Pure.
 *
 * A cash row's identity in Goaldy is its natural key (account, date, amount, currency,
 * description) and an ordinal; `externalId` is kept for reference only. So the description holds
 * the broker's `transactionID`: stable across replays and different for two identical deposits on
 * one day, whatever order a report lists them in. The broker's own text goes in the note. A row is
 * signed as it reached the account, in its own currency (the ledger stores currency per row and
 * converts when it reports), and is never deleted.
 */
import type { FeedTransaction, JobAccount } from '@goaldy/sdk'
import { toMajor, type FlexStatement } from './report.ts'

const TYPE = 'Deposits/Withdrawals'

export interface PlannedTransfers {
  transfers: FeedTransaction[]
  warnings: string[]
}

export function transfersFor(statement: FlexStatement, account: JobAccount): PlannedTransfers {
  const rows: FeedTransaction[] = []
  const warnings: string[] = []
  for (const c of statement.cashTransactions) {
    if (c.type !== TYPE || c.date < account.historyFrom) continue
    const amount = toMajor(c.amount, c.currency)
    if (amount === 0) { warnings.push(`The ${c.currency} cash movement ${c.transactionID} on ${c.date} rounds to nothing: not logged.`); continue }
    rows.push({
      accountId: account.accountId,
      date: c.date,
      amount,
      currency: c.currency,
      description: `IBKR ${amount > 0 ? 'deposit' : 'withdrawal'} ${c.transactionID}`,
      ...(c.description ? { note: c.description } : {}),
      type: 'transfer',
      externalId: c.transactionID,
    })
  }
  return { transfers: rows, warnings }
}
