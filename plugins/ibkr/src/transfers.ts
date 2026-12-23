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
import { msg, type Msg } from './messages.ts'
import { toMajor, type FlexStatement } from './report.ts'

const TYPE = 'Deposits/Withdrawals'

export interface PlannedTransfers {
  transfers: FeedTransaction[]
  warnings: Msg[]
}

export function transfersFor(statement: FlexStatement, account: JobAccount): PlannedTransfers {
  const rows: FeedTransaction[] = []
  const warnings: Msg[] = []
  for (const c of statement.cashTransactions) {
    if (c.type !== TYPE || c.date < account.historyFrom) continue
    const amount = toMajor(c.amount, c.currency)
    if (amount === 0) { warnings.push(msg('cash_movement_rounds', { currency: c.currency, id: c.transactionID, date: c.date })); continue }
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
