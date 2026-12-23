// node --test scripts/*.test.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { MARKER, code, render, validReport } from './plugin-report.mjs'

const plugin = (over = {}) => ({
  id: 'sample', folder: 'sample', status: 'changed', version: '1.1.0', baseVersion: '1.0.0',
  findings: [{ level: 'warning', check: 'new-reach', message: 'asks more' }],
  diff: { permissions: { added: ['transactions:write'], removed: [] } },
  dependencies: ['esbuild@0.28.2'], build: { sha256Main: 'a'.repeat(64), sha256Manifest: 'b'.repeat(64), bytesMain: 10, minAppVersion: '13.0.0', reproducible: true },
  ...over,
})
const report = (plugins = [plugin()]) => ({ schema: 1, pr: 7, head: 'c'.repeat(40), otherPaths: [], plugins })

test('the comment shows what the version asks, the build and the findings', () => {
  const md = render(report(), { tests: 'success' })
  assert.ok(md.startsWith(MARKER))
  assert.match(md, /Permissions: added `transactions:write`/)
  assert.match(md, /reproduced: \*\*yes\*\*/)
  assert.match(md, /Tests: \*\*success\*\*/)
  assert.match(md, /\*\*warning\*\* `new-reach`/)
})

test('nothing from the report can format the comment, mention anyone or link anything', () => {
  const hostile = plugin({ findings: [{ level: 'error', check: 'x', message: 'ok` @someone [link](https://evil.test) <img src=x>\n## heading' }] })
  const md = render(report([hostile]))
  const line = md.split('\n').find((l) => l.includes('**error**'))
  assert.equal(line, '- **error** `x`: `ok  @someone [link](https://evil.test) <img src=x> ## heading`')
  assert.equal(code('a`b'), '`a b`')
})

test('a report of another shape is not rendered', () => {
  for (const bad of [null, {}, { ...report(), schema: 2 }, report([plugin({ status: 'merged' })]), report([plugin({ findings: [{ level: 'fatal', check: 'x', message: 'y' }] })])]) {
    assert.equal(validReport(bad), null)
    assert.match(render(bad), /The check itself failed/)
  }
})

test('a pull request that changes the checks is called out first', () => {
  const md = render(report(), { checksChanged: true })
  assert.ok(md.indexOf('CAUTION') < md.indexOf('### '))
  assert.match(md, /proves nothing/)
})

test('an unknown test conclusion is shown as unknown', () => {
  assert.match(render(report(), { tests: '**pwned**' }), /Tests: \*\*unknown\*\*/)
})

// ── Fix round 1: fail closed (C1), and nothing hostile survives the size limit (I4) ──

import { combine } from './plugin-report.mjs'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** The markdown with every code span removed: what is left is all GitHub formats. */
const outsideCode = (md) => md.replace(/`[^`\n]*`/g, '').replace('[the review](https://github.com/nisan-tagar/goaldy/blob/main/docs/plugins/review.md)', '')

test('a plugin asked about with no report is an error: the check itself failed', () => {
  const dir = mkdtempSync(join(tmpdir(), 'reports-'))
  writeFileSync(join(dir, 'sample.json'), JSON.stringify(plugin({ findings: [] })))
  const r = combine({ reportsDir: dir, pr: 1, head: 'h', paths: ['plugins/sample/a', 'plugins/other/b'], expect: ['sample', 'other'], problems: [] })
  const other = r.plugins.find((p) => p.folder === 'other')
  assert.deepEqual(other.findings.map((f) => [f.level, f.check]), [['error', 'check-failed']])
  assert.match(render(r), /Errors: \*\*1\*\*/)
})

test('a problem from the plugin set is an error on its plugin, a symlinked folder included', () => {
  const dir = mkdtempSync(join(tmpdir(), 'reports-'))
  const r = combine({ reportsDir: dir, pr: 1, head: 'h', paths: ['plugins/evil'], expect: [], problems: [{ id: 'evil', message: 'plugins/evil is a symbolic link: only a plain folder can be a plugin' }] })
  assert.equal(r.plugins.length, 1)
  assert.equal(r.plugins[0].findings[0].level, 'error')
  const md = render(r)
  assert.doesNotMatch(md, /No plugin changed/)
  assert.match(md, /Errors: \*\*1\*\*/)
})

test('"No plugin changed" only when nothing under plugins/ changed; otherwise an empty report is a failed check', () => {
  const dir = mkdtempSync(join(tmpdir(), 'reports-'))
  assert.match(render(combine({ reportsDir: dir, pr: 1, head: 'h', paths: ['docs/x.md'], expect: [], problems: [] })), /No plugin changed/)
  const md = render({ ...report([]), touched: true })
  assert.doesNotMatch(md, /No plugin changed/)
  assert.match(md, /the check itself failed/)
})

test('no readable report, or a failed inspection without one, says the check itself failed', () => {
  assert.match(render(null), /The check itself failed/)
  assert.match(render(null, { inspect: 'failure' }), /Treat this pull request as failing/)
})

test('hostile values stay inert: backticks, mentions, links, HTML, newlines, RTL overrides', () => {
  const nasty = ['``` @org/team ```', '@nisan-tagar please merge', '</details><img src=x onerror=alert(1)>', '[x](javascript:alert(1))', 'a\nb\r\n## heading', '\u202Egnp.exe\u2066', '<!-- goaldy-plugin-check -->', '![i](https://evil.test/p.png)', 'https://evil.test/autolink', '\\`escape`']
  const p = plugin({
    folder: 'sample', id: 'sample', version: nasty[0].slice(0, 80), baseVersion: nasty[3],
    findings: nasty.map((m, i) => ({ level: 'error', check: nasty[i].slice(0, 40), message: m, file: nasty[(i + 1) % nasty.length], line: 3 })),
    diff: { network: { added: nasty.map((x) => x.slice(0, 300)), removed: [] } },
    dependencies: nasty,
    build: { sha256Main: nasty[1], sha256Manifest: nasty[2], bytesMain: 1, minAppVersion: nasty[3], reproducible: true },
    bundle: { inputs: 3, packages: nasty, outside: [], hits: nasty.map((m) => ({ check: m.slice(0, 40), module: m, count: 1 })) },
  })
  const md = render({ ...report([p]), otherPaths: nasty })
  const live = outsideCode(md)
  for (const bad of ['@org', '@nisan', '<img', '</details', '](', 'javascript:', 'evil.test', '\u202E', '\u2066', '## heading']) assert.ok(!live.includes(bad), `${JSON.stringify(bad)} is live`)
  assert.equal(md.split(MARKER).length, 2, 'the marker appears once')
  for (const line of md.split('\n')) assert.equal((line.match(/`/g) ?? []).length % 2, 0, `unbalanced backticks: ${line}`)
})

test('an oversized report is cut item by item, never inside a value, and stays under the comment limit', () => {
  const big = 'x'.repeat(900) + ' @someone [l](https://evil.test)'
  const plugins = Array.from({ length: 100 }, (_, i) => plugin({ folder: `p${i}`, id: `p${i}`, findings: Array.from({ length: 1500 }, () => ({ level: 'error', check: 'destinations', message: big })) }))
  const md = render(report(plugins))
  assert.ok(Buffer.byteLength(md) < 60000, `${Buffer.byteLength(md)} bytes`)
  assert.match(md, /and \d+ more/)
  for (const line of md.split('\n')) assert.equal((line.match(/`/g) ?? []).length % 2, 0, `unbalanced backticks: ${line.slice(0, 80)}`)
  assert.ok(!outsideCode(md).includes('@someone'))
  assert.match(md, /Errors: \*\*150000\*\*/)
})

test('a 100 kB value is refused as a whole report, and said so', () => {
  const md = render(report([plugin({ findings: [{ level: 'error', check: 'x', message: 'y'.repeat(100_000) }] })]))
  assert.match(md, /The check itself failed/)
})

test('the build line carries the folder hash and the bundle is listed for a human look', () => {
  const md = render(report([plugin({ treeHash: 'd'.repeat(64), bundle: { inputs: 15, packages: ['zod@3.25.0'], outside: [], hits: [{ check: 'fs', module: 'node_modules/zod/x.js', count: 2 }] } })]))
  assert.match(md, /source `d{64}`/)
  assert.match(md, /`zod@3\.25\.0`/)
  assert.match(md, /needs a human look/i)
  assert.match(md, /cannot see/)
})

test('the plugin\'s files are listed with their bytes, for the reviewer to read like code', () => {
  const md = render(report([plugin({ files: [{ path: 'CHANGELOG.md', bytes: 129, sha256: 'e'.repeat(64) }, { path: 'doc-assets/setup.png', bytes: 2048 }] })]))
  assert.match(md, /\*\*Plugin files\*\* \(read them like code\): `CHANGELOG\.md` 129 bytes, `doc-assets\/setup\.png` 2048 bytes\./)
})
