import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { dividendsFor } from '../src/dividends.ts'
import { exact, parseReport, type CashTransaction, type FlexStatement } from '../src/report.ts'
import { text } from './text.ts'
import { buildReport } from './fixtures/build-report.ts'

const recorded = readFileSync(new URL('./fixtures/report.xml.txt', import.meta.url), 'utf8')
const [one, two] = parseReport(recorded).statements as [FlexStatement, FlexStatement]
const FROM = '2026-01-01'

test('a dividend and its tax row are one dividend of what reached the account, gross and tax in the note', () => {
  const { dividends, warnings } = dividendsFor(one, FROM)
  assert.deepEqual(warnings, [])
  assert.deepEqual(dividends.map((d) => d.request), [
    {
      kind: 'dividend', date: '2026-11-16', externalId: 'div-7000000001', amount: 10.62, // 12.50 - 1.88, exactly
      symbol: 'ACME', isin: 'US0000000101', securityExternalId: '100000001', name: 'ACME WIDGETS INC', currency: 'USD', securityKind: 'stock',
      note: 'Gross 12.50, tax withheld 1.88',
    },
    {
      kind: 'dividend', date: '2026-11-20', externalId: 'div-7000000002', amount: 40,
      symbol: 'GLBX', isin: 'US0000000202', securityExternalId: '100000002', name: 'GLOBEX WORLD EQUITY ETF', currency: 'USD', securityKind: 'etf',
    },
  ])
})

test('interest rows are not logged', () => {
  const ids = dividendsFor(one, FROM).dividends.map((d) => d.externalId)
  assert.ok(!ids.includes('9000000206') && !ids.includes('9000000207'))
})

test('a dividend in another currency is netted there, then converted at its rate once', () => {
  const [init] = dividendsFor(two, FROM).dividends
  assert.equal(init!.request.amount, 11.98) // (15.00 - 3.96) × 1.085 = 11.9784
  assert.equal(init!.request.currency, 'EUR')
  assert.equal(init!.request.note, 'Gross 15.00 EUR, tax withheld 3.96 EUR')
})

const div = one.cashTransactions.find((c) => c.type === 'Dividends')!
const tax = one.cashTransactions.find((c) => c.type === 'Withholding Tax')!
const with_ = (...cashTransactions: CashTransaction[]): FlexStatement => ({ ...one, cashTransactions })

test('a tax row whose dividend is not in the report is a warning, never a guess', () => {
  const lone = { ...tax, actionID: '7000000099', transactionID: '9000000999' }
  const { dividends, warnings } = dividendsFor(with_(div, lone), FROM)
  assert.deepEqual(dividends.map((d) => d.request.amount), [12.5])
  assert.equal(warnings.length, 1)
  assert.match(text(warnings[0]!), /ACME/)
  assert.match(text(warnings[0]!), /2026-11-16/)
})

test('without an actionID, a tax row joins the one dividend of its security on its day', () => {
  const { dividends, warnings } = dividendsFor(with_({ ...div, actionID: '' }, { ...tax, actionID: '' }), FROM)
  assert.deepEqual(warnings, [])
  assert.deepEqual(dividends.map((d) => d.request.amount), [10.62])
})

test('without an actionID and two dividends of the security that day, the tax row is a warning', () => {
  const second = { ...div, actionID: '7000000005', transactionID: '9000000210', amount: exact('3') }
  const { dividends, warnings } = dividendsFor(with_(div, second, { ...tax, actionID: '' }), FROM)
  assert.deepEqual(dividends.map((d) => d.request.amount), [12.5, 3])
  assert.equal(warnings.length, 1)
})

test('a payment netting to zero or less is skipped with a warning', () => {
  const { dividends, warnings } = dividendsFor(with_({ ...div, amount: exact('1.88') }, tax), FROM)
  assert.equal(dividends.length, 0)
  assert.match(text(warnings[0]!), /ACME/)
})

test('a payment in lieu is a dividend; a reversal in the same action nets in', () => {
  const inLieu = { ...div, type: 'Payment In Lieu Of Dividends' }
  const reversal = { ...div, transactionID: '9000000211', amount: exact('-12.50') }
  const again = { ...div, transactionID: '9000000212', amount: exact('12.40') }
  const { dividends } = dividendsFor(with_(inLieu, reversal, again, tax), FROM)
  assert.equal(dividends.length, 1)
  assert.equal(dividends[0]!.externalId, 'div-7000000001')
  assert.equal(dividends[0]!.request.amount, 10.52)
  assert.equal(dividends[0]!.request.note, 'Gross 12.40, tax withheld 1.88')
})

test('a tax row arriving in a later report keeps the id and changes the fingerprint', () => {
  const [before] = dividendsFor(with_(div), FROM).dividends
  const [after] = dividendsFor(with_(div, tax), FROM).dividends
  assert.equal(before!.externalId, after!.externalId)
  assert.notEqual(before!.fingerprint, after!.fingerprint)
  assert.equal(after!.request.amount, 10.62)
})

test('nothing dated before the first day is planned', () => {
  assert.deepEqual(dividendsFor(one, '2026-11-17').dividends.map((d) => d.externalId), ['div-7000000002'])
})

test('a built report without Cash Transactions plans no dividend', () => {
  const [st] = parseReport(buildReport({ omit: ['CashTransactions'] })).statements
  assert.deepEqual(dividendsFor(st!, FROM), { dividends: [], warnings: [] })
})

test('a dividend\'s fingerprint is the same with and without its position in the report', () => {
  const [held] = dividendsFor(one, FROM).dividends
  const [soldOut] = dividendsFor({ ...one, positions: [], trades: [] }, FROM).dividends
  assert.equal(held!.externalId, soldOut!.externalId)
  assert.notEqual(held!.request.name, soldOut!.request.name)
  assert.equal(held!.fingerprint, soldOut!.fingerprint)
})

test('rows with neither actionID nor conid are each their own payment', () => {
  const a = { ...div, actionID: '', conid: '', transactionID: '9000000220', amount: exact('2') }
  const b = { ...div, actionID: '', conid: '', transactionID: '9000000221', amount: exact('3') }
  const { dividends } = dividendsFor(with_(a, b), FROM)
  assert.deepEqual(dividends.map((d) => [d.externalId, d.request.amount]), [['9000000220', 2], ['9000000221', 3]])
})

test('tax rows netting positive (a reversal) read as tax refunded, never "withheld -x"', () => {
  const refund = { ...tax, transactionID: '9000000222', amount: exact('1.88') }
  const extra = { ...tax, transactionID: '9000000223', amount: exact('0.50') }
  const [d] = dividendsFor(with_(div, tax, refund, extra), FROM).dividends
  assert.equal(d!.request.amount, 13)
  assert.equal(d!.request.note, 'Gross 12.50, tax refunded 0.50')
  const [zero] = dividendsFor(with_(div, tax, refund), FROM).dividends
  assert.equal(zero!.request.note, undefined)
})

test('a dividend rounding to nothing is skipped with a warning', () => {
  const { dividends, warnings } = dividendsFor(with_({ ...div, amount: exact('0.004') }), FROM)
  assert.equal(dividends.length, 0)
  assert.match(text(warnings[0]!), /ACME.*nets to 0\.00/)
})

test('a dividend\'s id is its corporate action, whichever of its rows the report still holds', () => {
  const [all] = dividendsFor(with_(div, tax), FROM).dividends
  const replacement = { ...div, transactionID: '9000000231', amount: exact('12.40') }
  const [later] = dividendsFor(with_(replacement, tax), FROM).dividends
  assert.equal(all!.externalId, 'div-7000000001')
  assert.equal(later!.externalId, 'div-7000000001')
})
