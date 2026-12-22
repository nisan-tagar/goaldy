/**
 * The accounts a report shows: one `ProviderAccount` per statement. Pure. The holder's name is
 * never read: an account without an alias is named by its customer type, or by its ID.
 */
import { PluginError, type ProviderAccount } from '@goaldy/sdk/plugin'
import type { FlexReport, FlexStatement } from './report.ts'

export const INSTITUTION = 'Interactive Brokers'

/** What a link can switch on or off; the statement is always on. */
export const OFFERS = ['trades', 'transfers', 'valueHistory'] as const

/** The statement's base currency, or a failure naming the section the query lacks. */
export function baseCurrencyOf(statement: FlexStatement): string {
  if (statement.baseCurrency) return statement.baseCurrency
  throw new PluginError('plugin-error', `The report has no Account Information for ${statement.accountId}: tick it in the Flex Query.`)
}

export function accountOf(statement: FlexStatement): ProviderAccount {
  const base = baseCurrencyOf(statement)
  const others = [...statement.cash.map((c) => c.currency), ...statement.positions.map((p) => p.currency)]
    .filter((c) => c !== 'BASE_SUMMARY' && c !== base)
  const name = statement.alias ?? (statement.customerType ? `${statement.customerType} account` : `Account ${statement.accountId}`)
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
