import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { INSTITUTIONS } from '../src/institutions.ts'
import { LOCALES, placeholders } from './text.ts'

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
const { en, he } = LOCALES
const manifest = JSON.parse(read('../manifest.json')) as { settings: { id: string }[]; keywords?: string[] }
const source = readdirSync(new URL('../src/', import.meta.url)).filter((f) => f.endsWith('.ts')).map((f) => read(`../src/${f}`)).join('\n')

test('every message key the code names is in both locales, and every key in them is used', () => {
  const named = new Set([...source.matchAll(/(?:msg\(|PluginError\([^,()]+,\s*)'([a-z][a-z0-9_]*)'/g)].map((m) => m[1]!))
  for (const key of named) {
    assert.ok(key in en.messages, `en has no message ${key}`)
    assert.ok(key in he.messages, `he has no message ${key}`)
  }
  for (const key of Object.keys(en.messages)) assert.ok(source.includes(`'${key}'`), `the message ${key} is never used`)
  assert.deepEqual(Object.keys(he.messages).sort(), Object.keys(en.messages).sort())
})

test('the messages keep the SDK\'s limits, and Hebrew has English\'s placeholders', () => {
  const keys = Object.keys(en.messages)
  assert.ok(keys.length <= 100, `${keys.length} messages`)
  for (const key of keys) {
    assert.match(key, /^[a-z][a-z0-9_]{0,63}$/)
    for (const [tag, file] of [['en', en], ['he', he]] as const) {
      const text = file.messages[key]!
      assert.ok(text.length <= 200, `${tag} ${key} is ${text.length} characters`)
      assert.ok(!/[{}]/.test(text.replace(/\{[A-Za-z][A-Za-z0-9_]*\}/g, '')), `${tag} ${key} has a stray brace`)
    }
    assert.deepEqual(new Set(placeholders(he.messages[key]!)), new Set(placeholders(en.messages[key]!)), key)
    assert.ok(placeholders(en.messages[key]!).length <= 10, key)
  }
})

test('the setup steps and each setting\'s help are within the limits, in both locales', () => {
  assert.ok(en.setup!.steps.length >= 1 && en.setup!.steps.length <= 8)
  assert.equal(he.setup!.steps.length, en.setup!.steps.length)
  for (const step of [...en.setup!.steps, ...he.setup!.steps]) assert.ok(step.length > 0 && step.length <= 200, step)
  for (const file of [en, he]) assert.ok(file.description.length > 0 && file.description.length <= 500)
  for (const { id } of manifest.settings) {
    for (const file of [en, he]) {
      const help = file.settings[id]?.help
      assert.ok(help !== undefined && help.length > 0 && help.length <= 200, `${id}: ${help}`)
    }
  }
})

test('every setting has a label and every institution a name, in both locales', () => {
  for (const file of [en, he]) {
    assert.deepEqual(Object.keys(file.settings).sort(), manifest.settings.map((s) => s.id).sort())
    for (const { id } of manifest.settings) assert.ok(file.settings[id]!.label.length > 0, id)
    const names = file.settings.institution!.options!
    assert.deepEqual(Object.keys(names).sort(), INSTITUTIONS.map((i) => i.id).sort())
    for (const inst of INSTITUTIONS) assert.ok(names[inst.id]!.length > 0 && names[inst.id]!.length <= 100, inst.id)
  }
})

test('the manifest\'s keywords are lower case, at most 8 of 24 characters', () => {
  const words = manifest.keywords ?? []
  assert.ok(words.length >= 1 && words.length <= 8)
  for (const w of words) assert.match(w, /^[a-z0-9](?:[a-z0-9 -]{0,22}[a-z0-9])?$/)
  assert.equal(new Set(words).size, words.length)
})
