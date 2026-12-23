/**
 * Warnings and errors by key (SDK 13.1): each names one of `messages` in `locales/<tag>.json`, and
 * its values fill that text's `{name}` placeholders, so Goaldy shows it in the household's
 * language. A value is a short text or a number: a symbol, a date as the plugin has it, an ID, an
 * amount as text. Never a sentence: words go in the locale files.
 */
import type { MessageValues } from '@goaldy/sdk'

export interface Msg {
  key: string
  values?: MessageValues | undefined
}

export const msg = (key: string, values?: MessageValues): Msg => (values === undefined ? { key } : { key, values })

/** The same key and values: a repeated warning is shown once. */
export const msgId = (m: Msg): string => JSON.stringify([m.key, m.values ?? {}])
