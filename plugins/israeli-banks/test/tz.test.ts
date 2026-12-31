import assert from 'node:assert/strict'
import { test } from 'node:test'
import { jerusalemDay } from '../src/dates.ts'

// Its own test file, so its own process: it changes the process zone.
test('the process runs in Jerusalem, as Moneyman\'s does', async () => {
  process.env.TZ = 'UTC'
  // Visa Cal's purchase time has no offset: moment, like Date, reads it in the process zone.
  const purchase = '2026-12-23T23:30:00'
  assert.equal(jerusalemDay(new Date(purchase)), '2026-12-24', 'without src/tz.ts, a UTC process moves it to the next day')
  await import('../src/tz.ts')
  assert.equal(process.env.TZ, 'Asia/Jerusalem')
  assert.equal(jerusalemDay(new Date(purchase)), '2026-12-23')
})
