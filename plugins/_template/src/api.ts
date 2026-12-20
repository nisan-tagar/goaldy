/**
 * The provider's own API: the only file that talks to it. Replace the example data with real
 * calls. Every host you call must be listed in destinations.json, and every call takes `signal`,
 * so the job stops at its deadline.
 */
import type { ProviderAccount } from '@goaldy/sdk/plugin'

export interface Balance {
  externalId: string
  /** The day the provider says the balance is for, YYYY-MM-DD. */
  asOf: string
  /** Major units: 12.50, never 1250. */
  value: number
}

const BASE = 'https://api.example.com/v1'

/** The accounts the token can see. */
export async function listAccounts(token: string, signal: AbortSignal): Promise<ProviderAccount[]> {
  void token; void signal; void BASE
  // With `import { PluginError } from '@goaldy/sdk/plugin'` at the top:
  // const res = await fetch(`${BASE}/accounts`, { headers: { authorization: `Bearer ${token}` }, signal })
  // if (res.status === 401) throw new PluginError('sign-in', 'The API token was refused.')
  // if (!res.ok) throw new PluginError('provider-down', `The provider answered ${res.status}.`)
  return [
    { externalId: 'A1', name: 'Everyday account', institution: 'My Provider', kind: 'checking', currencies: ['USD'], offers: [] },
  ]
}

/** Today's balance of each account. */
export async function listBalances(token: string, signal: AbortSignal): Promise<Balance[]> {
  void token; void signal
  return [{ externalId: 'A1', asOf: new Date().toISOString().slice(0, 10), value: 1520.75 }]
}
