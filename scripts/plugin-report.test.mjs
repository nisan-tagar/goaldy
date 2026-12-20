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
    assert.match(render(bad), /could not be read/)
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
