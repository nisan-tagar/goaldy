import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { FeedTransaction } from '@goaldy/sdk'
import type { Transaction } from 'israeli-bank-scrapers-core/lib/transactions.js'
import { accountRows, dayBatches, normalizeCurrency } from '../src/rows.ts'
import { beinleumiResult, visaCalResult } from './fixtures/results.ts'
import { goaldyCurrency, moneymanKey, type NaturalKey } from './moneyman.ts'

const txnsOf = (r: ReturnType<typeof beinleumiResult>): Transaction[] => r.accounts![0]!.txns
const FROM = '2026-01-01'
const keyOf = (row: FeedTransaction, accountCurrency: string): NaturalKey => ({
  date: row.date,
  amount: row.amount,
  currency: goaldyCurrency(row.currency, accountCurrency),
  description: (row.description ?? '').trim().toLowerCase(),
})

test('the same key as Moneyman', () => {
  for (const result of [beinleumiResult(), visaCalResult()]) {
    const txns = txnsOf(result)
    const expected = txns.map((tx) => moneymanKey(tx, 'ILS')).filter((k) => k !== null)
    const { rows } = accountRows(txns, 'acc-1', '2000-01-01')
    assert.equal(rows.length, expected.length)
    assert.deepEqual(rows.map((r) => keyOf(r, 'ILS')), expected)
    for (const row of rows) {
      assert.equal(row.accountId, 'acc-1')
      assert.ok(!('externalId' in row))
    }
  }
  const [winter, summer] = accountRows(txnsOf(beinleumiResult()), 'a', FROM).rows
  assert.equal(winter!.date, '2026-12-24')
  assert.equal(summer!.date, '2026-07-02')
  assert.equal(accountRows(txnsOf(visaCalResult()), 'a', FROM).rows[0]!.date, '2026-12-23')
})

test('pending skipped and counted', () => {
  assert.equal(accountRows(txnsOf(visaCalResult()), 'a', FROM).pending, 1)
  assert.equal(accountRows(txnsOf(beinleumiResult()), 'a', FROM).pending, 1)
})

test('currency fallback', () => {
  assert.equal(normalizeCurrency('₪'), 'ILS')
  assert.equal(normalizeCurrency('NIS'), 'ILS')
  assert.equal(normalizeCurrency('$'), 'USD')
  assert.equal(normalizeCurrency('€'), 'EUR')
  assert.equal(normalizeCurrency('usd'), 'USD')
  assert.equal(normalizeCurrency(''), undefined)
  assert.equal(normalizeCurrency(undefined), undefined)
  const rows = accountRows(txnsOf(visaCalResult()), 'a', FROM).rows
  const by = (d: string) => rows.find((r) => r.description === d)!
  assert.equal(by('מסעדה בעיר').currency, 'ILS')
  assert.equal(by('ONLINE STORE').currency, 'USD')
  assert.equal(by('ONLINE STORE').amount, -61.2)
  assert.ok(!('currency' in by('חנות')))
  assert.ok(!('currency' in by('LONDON SHOP')), 'a symbol Goaldy does not know: the account\'s currency')
  assert.equal(by('BEIJING SHOP').currency, 'CNY')
  const odd = (chargedCurrency: string) => accountRows([{ ...txnsOf(visaCalResult())[0]!, chargedCurrency }], 'a', FROM).rows[0]!
  assert.ok(!('currency' in odd('376')), 'a numeric id')
  assert.equal(odd(' usd ').currency, 'USD')
  assert.equal(accountRows(txnsOf(beinleumiResult()), 'a', FROM).rows[0]!.currency, 'ILS')
})

test('instalment and future-dated rows are written as given', () => {
  const txns = txnsOf(visaCalResult())
  const rows = accountRows(txns, 'a', FROM).rows
  const second = rows.find((r) => r.description === 'רהיטים')!
  assert.equal(second.date, '2027-01-15')
  assert.equal(second.amount, -100)
  const future = rows.find((r) => r.description === 'מחשב')!
  assert.ok(future.date > new Date().toISOString().slice(0, 10))
  assert.equal(future.amount, -100)
})

test('odd rows: empty description, zero, over 500 characters', () => {
  const bein = accountRows(txnsOf(beinleumiResult()), 'a', FROM)
  const empty = bein.rows.find((r) => r.amount === -7.5)!
  assert.ok(!('description' in empty))
  assert.deepEqual(keyOf(empty, 'ILS'), moneymanKey(txnsOf(beinleumiResult()).find((t) => t.chargedAmount === -7.5)!, 'ILS'))
  assert.equal(bein.zero, 2)
  assert.ok(bein.rows.every((r) => r.amount !== 0 && r.amount !== null))
  // The feed route refuses a whole batch for one row out of shape: such a row is counted, never sent.
  const base = txnsOf(beinleumiResult())[0]!
  const long = accountRows([{ ...base, description: 'א'.repeat(501) }, { ...base, description: 'א'.repeat(500) }], 'a', FROM)
  assert.equal(long.overLong, 1)
  assert.deepEqual(long.rows.map((r) => r.description!.length), [500])
  const odd = accountRows([{ ...base, chargedAmount: Number.NaN }, { ...base, chargedAmount: Number.POSITIVE_INFINITY }], 'a', FROM)
  assert.equal(odd.zero, 2)
  assert.equal(odd.rows.length, 0)
  const noted = accountRows([{ ...base, memo: 'x'.repeat(2001) }, { ...base, memo: 'x'.repeat(2000) }], 'a', FROM).rows
  assert.ok(!('note' in noted[0]!))
  assert.equal(noted[1]!.note!.length, 2000)
})

test('notes: the memo when it says something', () => {
  const rows = accountRows(txnsOf(visaCalResult()), 'a', FROM).rows
  assert.equal(rows.find((r) => r.description === 'דלק')!.note, 'הוראת קבע')
  assert.ok(!('note' in rows.find((r) => r.description === 'מסעדה בעיר')!))
  const spaces = { ...txnsOf(visaCalResult())[0]!, memo: '   ' }
  assert.ok(!('note' in accountRows([spaces], 'a', FROM).rows[0]!))
})

test('rows before the account\'s start', () => {
  const r = accountRows(txnsOf(beinleumiResult()), 'a', '2026-12-25')
  assert.equal(r.beforeStart, 2) // 2026-07-02 and 2026-12-24; the row of 2026-12-25 is kept
  assert.equal(r.rows.length, 3)
  assert.ok(r.rows.every((row) => row.date >= '2026-12-25'))
})

test('two identical rows stay two', () => {
  const coffees = accountRows(txnsOf(beinleumiResult()), 'a', FROM).rows.filter((r) => r.description === 'קפה')
  assert.equal(coffees.length, 2)
  assert.deepEqual(coffees[0], coffees[1])
})

test('dayBatches never splits a day', () => {
  const row = (date: string, i: number): FeedTransaction => ({ accountId: 'a', date, amount: -i })
  const rows = [row('2026-12-01', 1), row('2026-12-01', 2), row('2026-12-01', 3), row('2026-12-02', 4), row('2026-12-02', 5), row('2026-12-03', 6), row('2026-12-03', 7)]
  assert.deepEqual(dayBatches(rows, 4).map((b) => b.length), [3, 4])
  assert.deepEqual(dayBatches(rows, 4).flat(), rows)
  const big = [row('2026-12-01', 1), row('2026-12-01', 2), row('2026-12-01', 3), row('2026-12-01', 4), row('2026-12-01', 5), row('2026-12-02', 6)]
  assert.deepEqual(dayBatches(big, 4).map((b) => b.length), [5, 1])
  assert.deepEqual(dayBatches([], 4), [])
  assert.deepEqual(dayBatches(rows).map((b) => b.length), [7])
  // Out of order: grouped by day, in day order.
  assert.deepEqual(dayBatches([row('2026-12-02', 1), row('2026-12-01', 2), row('2026-12-02', 3)], 2).map((b) => b.map((r) => r.amount)), [[-2], [-1, -3]])
})
