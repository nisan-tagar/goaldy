/** The date checks, run once per process zone: each test file that imports this sets its own TZ first. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { addDays, addMonths, jerusalemDay, jerusalemMidnight } from '../src/dates.ts'

export function dateCases(zone: string): void {
  test(`Jerusalem days and midnights, in a ${zone} process`, () => {
    assert.equal(jerusalemDay('2026-12-23T22:00:00.000Z'), '2026-12-24')
    assert.equal(jerusalemDay('2026-12-23T21:59:59.999Z'), '2026-12-23')
    assert.equal(jerusalemDay('2026-07-01T21:00:00.000Z'), '2026-07-02')
    assert.equal(jerusalemDay(new Date('2026-07-01T20:59:00.000Z')), '2026-07-01')
    assert.equal(jerusalemMidnight('2026-12-24').toISOString(), '2026-12-23T22:00:00.000Z')
    assert.equal(jerusalemMidnight('2026-07-02').toISOString(), '2026-07-01T21:00:00.000Z')
  })

  test(`the summer-time switches round-trip, in a ${zone} process`, () => {
    // Israel moves to summer time on the Friday before the last Sunday of March (2026-03-27), at 02:00.
    for (const day of ['2026-03-26', '2026-03-27', '2026-03-28', '2026-10-24', '2026-10-25', '2026-10-26']) {
      assert.equal(jerusalemDay(jerusalemMidnight(day)), day, day)
      assert.equal(jerusalemDay(new Date(jerusalemMidnight(day).getTime() - 1)), addDays(day, -1), day)
    }
    assert.equal(jerusalemMidnight('2026-03-27').toISOString(), '2026-03-26T22:00:00.000Z')
    assert.equal(jerusalemMidnight('2026-03-28').toISOString(), '2026-03-27T21:00:00.000Z')
  })

  test(`day and month arithmetic, in a ${zone} process`, () => {
    assert.equal(addDays('2026-12-31', 1), '2027-01-01')
    assert.equal(addDays('2026-03-01', -1), '2026-02-28')
    assert.equal(addDays('2026-03-29', -14), '2026-03-15')
    assert.equal(addMonths('2026-03-31', -1), '2026-02-28')
    assert.equal(addMonths('2028-03-31', -1), '2028-02-29')
    assert.equal(addMonths('2026-01-15', -13), '2024-12-15')
    assert.equal(addMonths('2026-10-31', 1), '2026-11-30')
  })
}
