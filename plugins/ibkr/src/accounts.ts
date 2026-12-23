/**
 * The accounts a report shows: one `ProviderAccount` per statement. Pure. The holder's name is
 * never read: an account without an alias is named by its customer type, or by its ID.
 */
import { PluginError, type ProviderAccount } from '@goaldy/sdk/plugin'
import type { FlexReport, FlexStatement } from './report.ts'

export const INSTITUTION = 'Interactive Brokers'

/** What a link can switch on or off; the statement is always on. */
export const OFFERS = ['trades', 'transfers', 'valueHistory'] as const

/**
 * An account ID with all but its last four characters masked (`U0001234` is `••••1234`), as Goaldy
 * shows account numbers. Four characters or fewer are shown as they are.
 */
export function maskId(id: string): string {
  return id.length <= 4 ? id : `${'•'.repeat(id.length - 4)}${id.slice(-4)}`
}

/**
 * How a progress line or a warning names an account: its discovered name; with the masked ID added
 * when two accounts share the name; the masked ID alone for an account the report does not show.
 */
export function accountLabels(accounts: ProviderAccount[]): (externalId: string) => string {
  const count = new Map<string, number>()
  for (const a of accounts) count.set(a.name, (count.get(a.name) ?? 0) + 1)
  return (id) => {
    const a = accounts.find((x) => x.externalId === id)
    if (a === undefined) return maskId(id)
    return count.get(a.name)! > 1 ? `${a.name} (${maskId(id)})` : a.name
  }
}

/** The statement's base currency, or a failure naming the section the query lacks. */
export function baseCurrencyOf(statement: FlexStatement): string {
  if (statement.baseCurrency) return statement.baseCurrency
  throw new PluginError('plugin-error', 'no_account_information', { account: maskId(statement.accountId) })
}

export function accountOf(statement: FlexStatement): ProviderAccount {
  const base = baseCurrencyOf(statement)
  const others = [...statement.cash.map((c) => c.currency), ...statement.positions.map((p) => p.currency)]
    .filter((c) => c !== 'BASE_SUMMARY' && c !== base)
  const name = statement.alias ?? (statement.customerType ? `${statement.customerType} account` : `Account ${maskId(statement.accountId)}`)
  return {
    externalId: statement.accountId,
    number: statement.accountId,
    name,
    institution: INSTITUTION,
    kind: 'investment',
    currencies: [base, ...new Set(others)],
    offers: [...OFFERS],
  }
}

export function accountsOf(report: FlexReport): ProviderAccount[] {
  return report.statements.map(accountOf)
}
