/** A library account as Goaldy lists it. The id is a hash: stable, and never the number itself. */
import { createHash } from 'node:crypto'
import type { ProviderAccount } from '@goaldy/sdk'
import type { TransactionsAccount } from 'israeli-bank-scrapers-core/lib/transactions.js'
import type { Institution } from './institutions.ts'
import { feedCurrency, normalizeCurrency } from './rows.ts'

export function externalIdOf(institutionId: string, accountNumber: string): string {
  return 'acct-' + createHash('sha256').update(`${institutionId}:${accountNumber}`).digest('hex').slice(0, 16)
}

export function toProviderAccount(inst: Institution, a: TransactionsAccount): ProviderAccount {
  return {
    externalId: externalIdOf(inst.id, a.accountNumber),
    name: `${inst.name} ****${a.accountNumber.slice(-4)}`,
    number: a.accountNumber,
    institution: inst.name,
    kind: inst.kind === 'bank' ? 'checking' : 'credit',
    currencies: [feedCurrency(normalizeCurrency(a.currency)) ?? 'ILS'],
    offers: [],
  }
}
