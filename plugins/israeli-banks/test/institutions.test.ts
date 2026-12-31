import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import defs from 'israeli-bank-scrapers-core/lib/definitions.js'
import {
  HISTORY_CEILING_DAYS, INSTITUTIONS, historyDays, institutionOf, readBackCap, type Institution, type SignInField,
} from '../src/institutions.ts'

type Setting = { id: string; type: string; required: boolean; fixed?: boolean; options?: { value: string }[]; showWhen?: { field: string; in: string[] } }
type Localized = Record<string, string>
const manifest = JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url), 'utf8')) as {
  settings: Setting[]
  howItWorks: { title: Localized; text: Localized }[]
  sync: { history: { maxDays: number; maxDaysBy: { field: string; days: Record<string, number> } }; readBack: Record<string, unknown> }
}
const library = defs as unknown as { CompanyTypes: Record<string, string>; SCRAPERS: Record<string, { name: string; loginFields: string[] }> }

/** One-time codes: not supported. */
const NOT_SUPPORTED = ['oneZero']

test('the table is the library\'s', () => {
  for (const inst of INSTITUTIONS) {
    const lib = library.SCRAPERS[inst.id]
    assert.ok(lib, `${inst.id} is not a library scraper`)
    assert.deepEqual([...inst.fields], lib.loginFields, inst.id)
    assert.equal(inst.name, lib.name, inst.id)
  }
  const expected = Object.values(library.CompanyTypes).filter((id) => !NOT_SUPPORTED.includes(id))
  assert.deepEqual(INSTITUTIONS.map((i) => i.id).sort(), expected.sort())
  assert.equal(INSTITUTIONS.length, 17)
  assert.equal(institutionOf('beinleumi')?.name, 'Beinleumi')
  assert.equal(institutionOf('oneZero'), undefined)
  assert.equal(institutionOf(42), undefined)
  assert.equal(institutionOf('toString'), undefined)
})

test('every library company is in the table', () => {
  const ids = new Set(INSTITUTIONS.map((i) => i.id))
  for (const company of Object.values(library.CompanyTypes)) {
    assert.ok(ids.has(company) || NOT_SUPPORTED.includes(company), `the library has a company the table lacks: ${company}`)
  }
})

/** The clamp's text as the scraper writes it: `subtract(3, 'months').add(1, 'day')`. */
function clampText(reach: NonNullable<Institution['reach']>): string {
  const parts: string[] = []
  if (reach.years > 0) parts.push(`subtract(${reach.years}, 'years')`)
  if (reach.months > 0) parts.push(`subtract(${reach.months}, 'months')`)
  if (reach.addDays > 0) parts.push(`add(${reach.addDays}, 'day')`)
  return parts.join('.')
}

test('the reach is the library\'s', () => {
  for (const inst of INSTITUTIONS) {
    const [file, said] = inst.source.split(': ')
    assert.ok(file?.startsWith('lib/scrapers/') && said, `${inst.id}: source "${inst.source}"`)
    const code = readFileSync(new URL(`../node_modules/israeli-bank-scrapers-core/${file}`, import.meta.url), 'utf8')
    if (inst.reach === null) {
      const unlimited = /moment\.default\.max\(startMomentLimit,/.test(code) && /year: 1600/.test(code)
      assert.ok(unlimited || !code.includes('subtract('), `${inst.id}: ${file} now limits the start`)
      continue
    }
    const clamp = clampText(inst.reach)
    assert.equal(said, clamp, `${inst.id}: the source names another clamp`)
    // The line that sets the limit: `const <name> = (0, _moment.default)().<clamp>;`, and <name> is moment.max's first argument.
    const line = code.split('\n').find((l) => l.includes(`= (0, _moment.default)().${clamp};`))
    assert.ok(line, `${inst.id}: ${file} no longer clamps with ${clamp}`)
    const name = /const (\w+) =/.exec(line)?.[1]
    assert.ok(name && code.includes(`_moment.default.max(${name},`), `${inst.id}: ${name} is not the start's limit in ${file}`)
  }
})

test('the reach is the manifest\'s', () => {
  const { history } = manifest.sync
  assert.equal(history.maxDays, HISTORY_CEILING_DAYS)
  assert.equal(history.maxDaysBy.field, 'institution')
  const expected: Record<string, number> = {}
  for (const inst of INSTITUTIONS) {
    const days = historyDays(inst)
    if (days !== null) expected[inst.id] = days
  }
  assert.deepEqual(history.maxDaysBy.days, expected)
  assert.ok(!('maxDaysBy' in manifest.sync.readBack))
  const of = (reach: Institution['reach']) => historyDays({ ...INSTITUTIONS[0]!, reach })
  assert.equal(of({ years: 0, months: 3, addDays: 1 }), 88)
  assert.equal(of({ years: 1, months: 0, addDays: 1 }), 364)
  assert.equal(of({ years: 1, months: 6, addDays: 1 }), 545)
  assert.equal(of({ years: 3, months: 0, addDays: 1 }), 1094)
  assert.equal(of({ years: 4, months: 0, addDays: 0 }), 1461)
  assert.equal(of(null), null)
  assert.equal(readBackCap(institutionOf('yahav')!), 88)
  assert.equal(readBackCap(institutionOf('hapoalim')!), 364)
  assert.equal(readBackCap(institutionOf('mizrahi')!), undefined)
  assert.equal(readBackCap(institutionOf('max')!), undefined)
  assert.equal(readBackCap(institutionOf('beinleumi')!), undefined)
})

const FIELDS: readonly SignInField[] = ['userCode', 'username', 'id', 'num', 'nationalID', 'card6Digits', 'password']

test('the manifest\'s fields follow the table', () => {
  const byId = new Map(manifest.settings.map((s) => [s.id, s]))
  const institution = byId.get('institution')!
  assert.equal(institution.type, 'select')
  assert.equal(institution.required, true)
  assert.equal(institution.fixed, true)
  assert.deepEqual(institution.options!.map((o) => o.value), INSTITUTIONS.map((i) => i.id))
  assert.deepEqual(manifest.settings.map((s) => s.id).sort(), ['institution', ...FIELDS].sort())
  for (const field of FIELDS) {
    const s = byId.get(field)!
    assert.equal(s.type, 'secret', field)
    assert.equal(s.required, true, field)
    assert.equal(s.fixed, undefined, field)
    if (field === 'password') {
      assert.equal(s.showWhen, undefined)
      continue
    }
    assert.equal(s.showWhen!.field, 'institution', field)
    assert.deepEqual([...s.showWhen!.in].sort(), INSTITUTIONS.filter((i) => i.fields.includes(field)).map((i) => i.id).sort(), field)
  }
  const sets: [string[], SignInField[]][] = [
    [['hapoalim'], ['userCode', 'password']],
    [['leumi', 'mizrahi', 'otsarHahayal', 'beinleumi', 'massad', 'pagi', 'union', 'visaCal', 'max'], ['username', 'password']],
    [['discount', 'mercantile'], ['id', 'password', 'num']],
    [['yahav'], ['username', 'nationalID', 'password']],
    [['isracard', 'amex'], ['id', 'card6Digits', 'password']],
    [['behatsdaa', 'beyahadBishvilha'], ['id', 'password']],
  ]
  assert.equal(sets.flatMap(([ids]) => ids).length, 17)
  for (const [ids, fields] of sets) for (const id of ids) assert.deepEqual([...institutionOf(id)!.fields], fields, id)

  assert.equal(manifest.howItWorks.length, 3)
  for (const step of manifest.howItWorks) {
    for (const tag of ['en', 'he']) {
      assert.ok(step.title[tag] && step.title[tag].length <= 40, `${tag} title ${step.title[tag]}`)
      assert.ok(step.text[tag] && step.text[tag].length <= 160, `${tag} text ${step.text[tag]}`)
    }
  }
})

test('kinds and reach', () => {
  assert.equal(institutionOf('visaCal')!.kind, 'card')
  assert.deepEqual(institutionOf('visaCal')!.reach, { years: 1, months: 6, addDays: 1 })
  assert.equal(institutionOf('yahav')!.kind, 'bank')
  assert.deepEqual(institutionOf('yahav')!.reach, { years: 0, months: 3, addDays: 1 })
  assert.equal(institutionOf('beinleumi')!.kind, 'bank')
  assert.equal(institutionOf('beinleumi')!.reach, null)
  const cards = INSTITUTIONS.filter((i) => i.kind === 'card').map((i) => i.id)
  assert.deepEqual(cards, ['visaCal', 'max', 'isracard', 'amex', 'behatsdaa', 'beyahadBishvilha'])
})
