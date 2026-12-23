import assert from 'node:assert/strict'
import { test } from 'node:test'
import { KEEP_DAYS, planCorrections, type Written } from '../src/corrections.ts'
import { dividendsFor } from '../src/dividends.ts'
import { planned, type PlannedTrade } from '../src/fingerprint.ts'
import { exact, ONE, parseReport, type CashTransaction, type FlexStatement } from '../src/report.ts'
import { tradesFor } from '../src/trades.ts'
import { buildReport } from './fixtures/build-report.ts'
import { text } from './text.ts'

const trade = (externalId: string, date: string, price = 10): PlannedTrade =>
  planned({ kind: 'buy', date, externalId, symbol: 'ACME', name: 'ACME WIDGETS INC', quantity: 1, price })
const window = { from: '2026-11-01', to: '2026-11-30' }
const ids = (ts: { externalId: string }[]) => ts.map((t) => t.externalId)
/** Ten trades on ten days from the 10th: enough that one gone is a small share. */
const ten = () => Array.from({ length: 10 }, (_, i) => trade(`${100 + i}`, `2026-11-${String(10 + i).padStart(2, '0')}`))

test('with no saved state, everything is written and remembered', () => {
  const now = [trade('1', '2026-11-03'), trade('2', '2026-11-20')]
  const c = planCorrections({}, now, window)
  assert.deepEqual(ids(c.write), ['1', '2'])
  assert.deepEqual(c.remove, [])
  assert.deepEqual(c.warnings, [])
  assert.deepEqual(c.next, { 1: ['2026-11-03', now[0]!.fingerprint, 't', 'ACME'], 2: ['2026-11-20', now[1]!.fingerprint, 't', 'ACME'] })
})

test('the same report again writes nothing and keeps the state', () => {
  const now = [trade('1', '2026-11-03'), trade('2', '2026-11-20')]
  const first = planCorrections({}, now, window)
  const again = planCorrections(first.next, now, window)
  assert.deepEqual([again.write, again.remove, again.warnings], [[], [], []])
  assert.deepEqual(again.next, first.next)
})

test('a changed trade is taken back and written again, once', () => {
  const prev = planCorrections({}, [trade('1', '2026-11-03', 10)], window).next
  const changed = [trade('1', '2026-11-03', 11)]
  const c = planCorrections(prev, changed, window)
  assert.deepEqual(c.remove, [{ externalId: '1', date: '2026-11-03', why: 'changed', kind: 't', symbol: 'ACME' }])
  assert.deepEqual(ids(c.write), ['1'])
  assert.equal(c.next['1']![1], changed[0]!.fingerprint)
  const after = planCorrections(c.next, changed, window)
  assert.deepEqual([after.write, after.remove], [[], []])
})

test('one trade of many no longer in the report, inside the window, is taken back (the sync warns once the delete succeeded)', () => {
  const prev = planCorrections({}, ten(), window).next
  const c = planCorrections(prev, ten().filter((t) => t.externalId !== '105'), window)
  assert.deepEqual(c.remove, [{ externalId: '105', date: '2026-11-15', why: 'gone', kind: 't', symbol: 'ACME' }])
  assert.deepEqual(c.warnings, [])
  assert.equal(c.next['105'], undefined)
})

test('reviewer round 2 probe: one cancelled trade among four is taken back; the cap is max(1, a fifth)', () => {
  const four = [trade('1', '2026-12-10'), trade('2', '2026-12-12'), trade('3', '2026-12-14'), trade('4', '2026-12-15')]
  const prev = planCorrections({}, four, { from: '2026-11-22', to: '2026-12-21' }).next
  const left = four.filter((t) => t.externalId !== '3')
  const c = planCorrections(prev, left, { from: '2026-11-22', to: '2026-12-21' })
  assert.deepEqual(c.remove.map((r) => r.externalId), ['3'])
  const later = planCorrections(prev, left, { from: '2026-12-01', to: '2026-12-30' })
  assert.deepEqual(later.remove.map((r) => r.externalId), ['3'])
  // Gone a day before the window opens: outside it, so nothing is judged.
  const past = planCorrections(prev, left.filter((t) => t.date >= '2026-12-15'), { from: '2026-12-15', to: '2027-01-13' })
  assert.deepEqual([past.remove, past.warnings], [[], []])
  assert.ok(past.next['3'])
  // Two of four is over max(1, 0.8): kept, each named.
  const two = planCorrections(prev, [four[0]!, four[3]!], { from: '2026-11-22', to: '2026-12-21' })
  assert.deepEqual(two.remove, [])
  assert.deepEqual(two.warnings.map((w) => text(w)), [
    'The report no longer shows 2 trades Goaldy holds, named next. Nothing was taken back: if the broker cancelled them, remove them in Goaldy.',
    'Not in the report: ACME on 2026-12-12 (2).',
    'Not in the report: ACME on 2026-12-14 (3).',
  ])
  // Each row is its own warning, its date a value of its own, exactly YYYY-MM-DD.
  assert.deepEqual(two.warnings[1], { key: 'gone_row', values: { symbol: 'ACME', date: '2026-12-12', id: '2' } })
})

test('rows not taken back are each named, five at most, then how many more', () => {
  const many = Array.from({ length: 40 }, (_, i) => trade(`${200 + i}`, '2026-11-20'))
  const c = planCorrections(planCorrections({}, many, window).next, many.slice(7), window)
  assert.deepEqual(c.remove, [])
  const told = c.warnings.map((w) => text(w))
  assert.match(told[0]!, /^The report no longer shows 7 trades Goaldy holds/)
  assert.deepEqual(told.slice(1), [200, 201, 202, 203, 204].map((id) => `Not in the report: ACME on 2026-11-20 (${id}).`).concat('And 2 more trades not in the report.'))
})

test('reviewer probe 1: a Trades section yielding no row takes nothing back', () => {
  const prev: Written = { 111: ['2026-11-20', 'aaaa', 't'], 222: ['2026-11-28', 'bbbb', 't'] }
  const c = planCorrections(prev, [], { from: '2026-11-02', to: '2026-12-01' })
  assert.deepEqual(c.remove, [])
  assert.match(text(c.warnings[0]!), /no longer shows 2 trades.*Nothing was taken back/)
  assert.deepEqual(c.next, prev)
})

test('nothing is taken back on the window\'s first three days', () => {
  const prev = planCorrections({}, [...ten(), trade('9', '2026-11-03')], window).next
  const c = planCorrections(prev, ten(), window)
  assert.deepEqual(c.remove, [])
  assert.match(text(c.warnings[0]!), /no longer shows 1 trade Goaldy holds, named next/)
  assert.equal(text(c.warnings[1]!), 'Not in the report: ACME on 2026-11-03 (9).')
  assert.ok(c.next['9'])
})

test('more than five, or more than a fifth of what is remembered, is never taken back', () => {
  const prev = planCorrections({}, ten(), window).next
  const share = planCorrections(prev, ten().slice(0, 7), window) // three of ten: 30%
  assert.deepEqual(share.remove, [])
  assert.match(text(share.warnings[0]!), /no longer shows 3 trades/)
  const many = Array.from({ length: 40 }, (_, i) => trade(`${200 + i}`, '2026-11-20'))
  const big = planCorrections(planCorrections({}, many, window).next, many.slice(6), window) // six of forty
  assert.deepEqual(big.remove, [])
})

test('a dividend missing is judged among dividends, not trades', () => {
  const div = (id: string, date: string) => planned({ kind: 'dividend', date, externalId: id, symbol: 'ACME', amount: 1 })
  const prev = planCorrections({}, [...ten(), div('d1', '2026-11-20')], window).next
  const c = planCorrections(prev, ten(), window)
  assert.deepEqual(c.remove, [])
  assert.deepEqual(c.warnings.map((w) => text(w)), [
    'The report no longer shows 1 dividend Goaldy holds, named next. Nothing was taken back: if the broker cancelled it, remove it in Goaldy.',
    'Not in the report: ACME on 2026-11-20 (d1).',
  ])
})

test('a written trade outside the report\'s window is left alone', () => {
  const prev: Written = { 9: ['2026-10-25', 'aaaaaaaaaaaaaaaa', 't'] }
  const c = planCorrections(prev, [], window)
  assert.deepEqual([c.remove, c.warnings], [[], []])
  assert.deepEqual(c.next, prev)
})

test(`the state keeps ${KEEP_DAYS} days before the report's last day`, () => {
  const prev: Written = { old: ['2026-10-15', 'aaaaaaaaaaaaaaaa', 't'], kept: ['2026-10-16', 'bbbbbbbbbbbbbbbb', 't'] }
  const c = planCorrections(prev, [], window)
  assert.deepEqual(Object.keys(c.next), ['kept'])
})

test('a change to a trade older than the kept days is a warning naming the date and security, never a rewrite', () => {
  const wide = { from: '2026-09-01', to: '2026-11-30' }
  const prev: Written = { 5: ['2026-10-01', 'aaaaaaaaaaaaaaaa', 't'] }
  const c = planCorrections(prev, [trade('5', '2026-10-01', 12)], wide)
  assert.deepEqual([c.write, c.remove], [[], []])
  assert.match(text(c.warnings[0]!), /ACME on 2026-10-01 \(5\) changed at the broker/)
})

test('a trade older than the kept days and not remembered is written: the route answers a repeat unchanged', () => {
  const wide = { from: '2026-09-01', to: '2026-11-30' }
  const c = planCorrections({}, [trade('6', '2026-09-10')], wide)
  assert.deepEqual(ids(c.write), ['6'])
  assert.equal(c.next['6'], undefined)
})

test('a trade cancelled in a later report is taken back when it is one of many', () => {
  const [st] = parseReport(buildReport()).statements
  const acme = st!.trades[0]!
  const more = Array.from({ length: 6 }, (_, i) => ({ ...acme, transactionID: `90000005${i}`, tradeID: `80000005${i}` }))
  const base = { ...st!, trades: [...st!.trades, ...more] }
  const wide = { from: '2026-10-25', to: '2026-11-30' }
  const first = planCorrections({}, tradesFor(base, '2026-01-01').trades, wide)
  const cancel = { ...acme, transactionID: '9000000917', buySell: 'BUY (Ca.)', quantity: exact('-4') }
  const later = tradesFor({ ...base, trades: [...base.trades, cancel] }, '2026-01-01')
  const c = planCorrections(first.next, later.trades, wide)
  assert.deepEqual(c.remove, [{ externalId: '9000000101', date: '2026-11-03', why: 'gone', kind: 't', symbol: 'ACME' }])
  assert.deepEqual(c.write, [])
})

// Reviewer probe 2: an original, its reversal and a replacement seen through a moving window.
const row = (id: string, date: string, amt: string): CashTransaction => ({ type: 'Dividends', transactionID: id, actionID: 'A1', amount: exact(amt), currency: 'USD', fxRateToBase: ONE,
  dateTime: date, date, settleDate: null, reportDate: date, conid: '9', isin: '', symbol: 'XYZ', description: '' })
const statement = (from: string, to: string, rows: CashTransaction[]): FlexStatement => ({ accountId: 'U1', alias: null, customerType: null, baseCurrency: 'USD', from, to,
  positions: [], cash: [], equity: [], trades: [], cashTransactions: rows, missing: [] })

test('reviewer probe 2: a reversal and its replacement across a moving window leave 12.00 written once', () => {
  const orig = row('100', '2026-11-01', '10.00'), rev = row('200', '2026-11-20', '-10.00'), rep = row('201', '2026-11-20', '12.00')
  let written: Written = {}
  const ledger = new Map<string, number>()
  const warnings: string[] = []
  for (const s of [statement('2026-10-22', '2026-11-20', [orig, rev, rep]), statement('2026-11-02', '2026-12-01', [rev, rep])]) {
    const c = planCorrections(written, dividendsFor(s, '2026-01-01').dividends, { from: s.from, to: s.to, currency: 'USD' })
    for (const r of c.remove) ledger.delete(r.externalId)
    for (const t of c.write) ledger.set(t.externalId, t.request.amount!)
    warnings.push(...c.warnings.map((w) => text(w)))
    written = c.next
  }
  assert.deepEqual([...ledger], [['div-A1', 12]])
  assert.match(warnings.join(' '), /Dividend of XYZ on 2026-11-01 \(div-A1\), logged as 12.00 USD: .*holds only part of it.*that amount may be stale\. Check it with the broker\./)
})

test('a dividend straddling two backfill spans is written once', () => {
  const orig = row('100', '2026-05-30', '10.00'), rev = row('200', '2026-06-02', '-10.00'), rep = row('201', '2026-06-02', '12.00')
  let written: Written = {}
  const posts: string[] = []
  for (const s of [statement('2025-06-01', '2026-05-31', [orig]), statement('2026-06-01', '2026-12-01', [rev, rep])]) {
    const c = planCorrections(written, dividendsFor(s, '2025-01-01').dividends, { from: s.from, to: s.to })
    posts.push(...c.write.map((t) => t.externalId))
    written = c.next
  }
  assert.deepEqual(posts, ['div-A1'])
})
