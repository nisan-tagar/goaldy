// node --test scripts/*.test.mjs
// One definition of the report's shape (scripts/lib/report-shape.mjs): whatever the checker can
// write, the renderer and the check's last step accept (fix round 2, N1).
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { checkPlugin, checkPluginSafely } from './plugin-check.mjs'
import { combine, render } from './plugin-report.mjs'
import { LIMITS, validPluginReport, validReport } from './lib/report-shape.mjs'

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..')
const json = (dir, file, fn) => { const p = join(dir, file); const v = JSON.parse(readFileSync(p, 'utf8')); fn(v); writeFileSync(p, JSON.stringify(v, null, 2)) }
function sample(edit = () => {}) {
  const root = mkdtempSync(join(tmpdir(), 'shape-'))
  const dir = join(root, 'sample')
  cpSync(join(REPO, 'plugins', 'sample'), dir, { recursive: true, filter: (p) => !p.includes('node_modules') })
  edit(dir)
  return dir
}
const overLimit = (r) => r.findings.some((f) => f.level === 'error' && f.check === 'over-limit')

/** The reviewer's cases, and a few more: each report the checker writes must validate, with an error. */
const cases = {
  'a 1,200-character script name': (d) => json(d, 'package.json', (p) => { p.scripts[`s${'x'.repeat(1199)}`] = 'true' }),
  'an over-long file path': (d) => { const deep = join(d, 'src', 'a'.repeat(200), 'b'.repeat(200)); mkdirSync(deep, { recursive: true }); writeFileSync(join(deep, 'x.ts'), "import { readFile } from 'node:fs/promises'\n") },
  'an over-long version': (d) => json(d, 'manifest.json', (m) => { m.version = `1.0.0-${'a'.repeat(100)}` }),
  'an over-long setting id': (d) => json(d, 'manifest.json', (m) => { m.settings = [{ id: 'k'.repeat(400), type: 'secret', required: true }] }),
  'an over-long host': (d) => json(d, 'destinations.json', (v) => { v.network = [`${'h'.repeat(60)}.${'i'.repeat(60)}.${'j'.repeat(60)}.${'k'.repeat(60)}.${'l'.repeat(60)}.test`] }),
}

for (const [name, edit] of Object.entries(cases)) {
  test(`the checker's report validates: ${name}`, () => {
    const r = checkPlugin({ dir: sample(edit) })
    assert.ok(validPluginReport(r), JSON.stringify(r).slice(0, 300))
    assert.ok(overLimit(r), 'an over-limit value is an error')
    const md = render({ schema: 1, pr: 1, head: 'h', otherPaths: [], plugins: [r] })
    assert.doesNotMatch(md, /The check itself failed/)
  })
}

test('an over-long bundled module path validates, with an error', () => {
  const dir = sample()
  const built = join(dirname(dir), 'built')
  mkdirSync(built)
  writeFileSync(join(built, 'main.js'), `// node_modules/${'m'.repeat(400)}/x.js\nimport 'node:fs'\nconst f = require('fs')\n`)
  writeFileSync(join(built, 'manifest.json'), readFileSync(join(dir, 'manifest.json')))
  const r = checkPlugin({ dir, built })
  assert.ok(validPluginReport(r))
  assert.ok(overLimit(r))
})

test('a crashed check and 101 plugins validate', () => {
  assert.ok(validPluginReport(checkPluginSafely({ dir: `/x/${'d'.repeat(500)}` }, () => { throw new Error('e'.repeat(5000)) })))
  const dir = mkdtempSync(join(tmpdir(), 'reports-'))
  const base = checkPlugin({ dir: sample() })
  for (let i = 0; i < 101; i++) writeFileSync(join(dir, `p${i}.json`), JSON.stringify({ ...base, id: `p${i}`, folder: `p${i}` }))
  const r = combine({ reportsDir: dir, pr: 1, head: 'h', paths: ['plugins/p0/x'], expect: [], problems: [] })
  assert.equal(r.plugins.length, 101)
  assert.ok(validReport(r))
  assert.ok(LIMITS.plugins >= 500, 'as many plugins as the catalogue holds')
})

test('combine caps problem ids and messages, and its report validates', () => {
  const dir = mkdtempSync(join(tmpdir(), 'reports-'))
  const r = combine({ reportsDir: dir, pr: 1, head: 'h', paths: [], expect: [`e${'x'.repeat(300)}`], problems: [{ id: 'q'.repeat(300), message: 'm'.repeat(5000) }] })
  assert.ok(validReport(r))
})

test('the check\'s last step: validate refuses a report the renderer would refuse', () => {
  const dir = mkdtempSync(join(tmpdir(), 'validate-'))
  const good = join(dir, 'good.json'); const bad = join(dir, 'bad.json')
  writeFileSync(good, JSON.stringify({ schema: 1, pr: 1, head: 'h', otherPaths: [], plugins: [] }))
  writeFileSync(bad, JSON.stringify({ schema: 1, pr: 1, head: 'h', otherPaths: [], plugins: [{ id: 'a', folder: 'a', status: 'new', findings: [{ level: 'info', check: 'package', message: 'x'.repeat(1200) }] }] }))
  const cli = join(REPO, 'scripts', 'plugin-report.mjs')
  execFileSync('node', [cli, 'validate', '--report', good])
  assert.throws(() => execFileSync('node', [cli, 'validate', '--report', bad], { stdio: 'pipe' }), (e) => e.status === 1 && /not in the shape/.test(String(e.stderr)))
})

test('1,001 plugins are never cut to fit: the report fails validation, naming the limit (fix round 3)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'reports-'))
  const base = checkPlugin({ dir: sample() })
  const clean = { ...base, findings: [] }
  for (let i = 0; i <= LIMITS.plugins; i++) {
    const findings = i === LIMITS.plugins ? [{ level: 'error', check: 'eval', message: 'eval: no code built at run time' }] : []
    writeFileSync(join(dir, `p${String(i).padStart(4, '0')}.json`), JSON.stringify({ ...clean, id: `p${i}`, folder: `p${String(i).padStart(4, '0')}`, findings }))
  }
  const r = combine({ reportsDir: dir, pr: 1, head: 'h', paths: ['plugins/p0000/x'], expect: [], problems: [] })
  assert.equal(r.plugins.length, LIMITS.plugins + 1)
  assert.equal(r.plugins.flatMap((p) => p.findings).filter((f) => f.level === 'error').length, 1)
  const file = join(dir, '..', `combined-${Date.now()}.json`)
  writeFileSync(file, JSON.stringify(r))
  assert.throws(() => execFileSync('node', [join(REPO, 'scripts', 'plugin-report.mjs'), 'validate', '--report', file], { stdio: 'pipe' }),
    (e) => e.status === 1 && /more than 1000 plugins/.test(String(e.stderr)))
})
