/**
 * A connection's settings, validated: the institution and exactly its sign-in fields. Shapes and
 * bounds only. An error names the field, never its value.
 */
import { PluginError } from '@goaldy/sdk/plugin'
import { institutionOf, type Institution, type SignInField } from './institutions.ts'

export interface ConnectionSettings {
  institution: Institution
  /** Exactly the institution's fields, trimmed but for the password. */
  credentials: Record<string, string>
  /** The values as given and as sent, for scrubbing a text before it is shown. */
  secrets: string[]
}

const DIGITS: Partial<Record<SignInField, RegExp>> = {
  card6Digits: /^\d{6}$/,
  id: /^\d{5,9}$/,
  nationalID: /^\d{5,9}$/,
}
const MAX_LENGTH = 200

export function readSettings(settings: Record<string, string | boolean>): ConnectionSettings {
  const chosen = settings.institution
  const institution = institutionOf(chosen)
  if (institution === undefined) {
    throw new PluginError('sign-in', 'institution_not_supported', { institution: typeof chosen === 'string' ? chosen.slice(0, 100) : '' })
  }
  const credentials: Record<string, string> = {}
  const secrets = new Set<string>()
  for (const field of institution.fields) {
    const raw = settings[field]
    if (raw === undefined || raw === '') throw new PluginError('sign-in', 'field_missing', { field })
    if (typeof raw !== 'string') throw new PluginError('sign-in', 'field_malformed', { field })
    const value = field === 'password' ? raw : raw.trim()
    if (value.trim() === '') throw new PluginError('sign-in', 'field_missing', { field })
    if (value.length > MAX_LENGTH || DIGITS[field]?.test(value) === false) throw new PluginError('sign-in', 'field_malformed', { field })
    credentials[field] = value
    secrets.add(raw)
    secrets.add(value)
  }
  return { institution, credentials, secrets: [...secrets] }
}
