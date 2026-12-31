/**
 * Renders a keyed warning or error as Goaldy shows it, from `locales/<tag>.json`, so a test can
 * read the sentence. It fails a test on a key the locale lacks, a placeholder left unfilled or a
 * value the text does not use: each is a message the household would see wrong.
 */
import { readFileSync } from 'node:fs'
import { PluginError } from '@goaldy/sdk/plugin'
import type { MessageValues } from '@goaldy/sdk'
import type { TestContext } from '@goaldy/sdk/testing'

export interface Msg {
  key: string
  values?: MessageValues | undefined
}

export type LocaleFile = {
  description: string
  setup?: { steps: string[] }
  settings: Record<string, { label: string; help?: string; options?: Record<string, string> }>
  messages: Record<string, string>
}
const load = (tag: string): LocaleFile => JSON.parse(readFileSync(new URL(`../locales/${tag}.json`, import.meta.url), 'utf8')) as LocaleFile

export const LOCALES = { en: load('en'), he: load('he') }

export const PLACEHOLDER = /\{([A-Za-z][A-Za-z0-9_]*)\}/g
export const placeholders = (text: string): string[] => [...text.matchAll(PLACEHOLDER)].map((m) => m[1]!)

export function text(m: Msg, tag: keyof typeof LOCALES = 'en'): string {
  const template = LOCALES[tag].messages[m.key]
  if (template === undefined) throw new Error(`no ${tag} message for the key "${m.key}"`)
  const values = m.values ?? {}
  const wanted = new Set(placeholders(template))
  for (const name of wanted) if (!(name in values)) throw new Error(`${m.key}: no value for {${name}}`)
  for (const name of Object.keys(values)) if (!wanted.has(name)) throw new Error(`${m.key}: the value ${name} names no placeholder`)
  for (const [name, v] of Object.entries(values)) {
    if (typeof v === 'string' ? v.length > 200 : !Number.isFinite(v)) throw new Error(`${m.key}: the value ${name} is too long or not finite`)
  }
  if (Object.keys(values).length > 10) throw new Error(`${m.key}: more than 10 values`)
  return template.replace(PLACEHOLDER, (_, name: string) => String(values[name]))
}

/** A thrown PluginError's text. */
export function errorText(e: unknown): string {
  if (!(e instanceof PluginError)) throw new Error(`not a PluginError: ${String(e)}`)
  return text({ key: e.message, values: e.values })
}

/** The warnings `ctx.warn` was given for one account (or the job's, for `null`), rendered. */
export function warned(ctx: TestContext, account: string | null): string[] {
  return ctx.warned.filter((w) => (w.account ?? null) === account).map((w) => text(w))
}
