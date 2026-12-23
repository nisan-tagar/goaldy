import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { buildReport } from './fixtures/build-report.ts'

// The checked-in recorded report. It is `.xml.txt` because the plugin check reads only source,
// JSON, Markdown and text files; it is XML all the same.
const recorded = readFileSync(new URL('./fixtures/report.xml.txt', import.meta.url), 'utf8')

test('the checked-in report is what buildReport() writes', () => {
  assert.equal(recorded, buildReport(), 'run: node test/fixtures/write-report.ts')
})

test('the report holds no email address', () => {
  assert.doesNotMatch(recorded, /[\w.+-]+@[\w-]+\.[\w.]+/)
})

test('the report holds no account number but the two invented ones', () => {
  const numbers = new Set(recorded.match(/\b[A-Z]{1,2}\d{5,9}\b/g) ?? [])
  assert.deepEqual([...numbers].sort(), ['U0000001', 'U0000002'])
})

test('the report has two statements in the Flex shape', () => {
  assert.match(recorded, /^<\?xml[^>]*\?>\n<FlexQueryResponse /)
  assert.equal(recorded.match(/<FlexStatement /g)?.length, 2)
  for (const section of ['AccountInformation', 'OpenPositions', 'CashReport', 'EquitySummaryInBase', 'Trades', 'CashTransactions']) {
    assert.equal(recorded.match(new RegExp(`<${section}[ >/]`, 'g'))?.length, 2, section)
  }
})

test('buildReport can leave a section out, or keep it empty', () => {
  const xml = buildReport({ omit: ['Trades'], empty: ['CashTransactions'] })
  assert.doesNotMatch(xml, /<Trades|<Trade /)
  assert.equal(xml.match(/<CashTransactions \/>/g)?.length, 2)
  assert.doesNotMatch(xml, /<CashTransaction /)
})
