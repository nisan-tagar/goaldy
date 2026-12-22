/**
 * check, discover and sync. Not built yet: tasks 5 and 12 of the plan in CLAUDE.md. Until then
 * each job fails as a plugin error, so nothing is written.
 */
import { PluginError, type SyncProvider } from '@goaldy/sdk/plugin'

const notYet = (): never => {
  throw new PluginError('plugin-error', 'This version of the Interactive Brokers plugin cannot sync yet.')
}

export const provider: SyncProvider = {
  async check() { return notYet() },
  async discover() { return notYet() },
  async sync() { return notYet() },
}
