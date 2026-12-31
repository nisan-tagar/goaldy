import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PluginError } from '@goaldy/sdk/plugin'
import { INSTITUTIONS } from '../src/institutions.ts'
import { readSettings } from '../src/settings.ts'
import { errorText } from './text.ts'

const ALL = { userCode: 'AB1234', username: 'user1', id: '123456789', num: 'X9', nationalID: '012345678', card6Digits: '123456', password: 'pw-1' }

function refused(settings: Record<string, string | boolean>, key: string, values: Record<string, string>): PluginError {
  try {
    readSettings(settings)
  } catch (e) {
    assert.ok(e instanceof PluginError)
    assert.equal(e.kind, 'sign-in')
    assert.equal(e.message, key)
    assert.deepEqual(e.values, values)
    errorText(e)
    return e
  }
  assert.fail(`no ${key}`)
}

test('every institution\'s fields, and only those', () => {
  for (const inst of INSTITUTIONS) {
    const s = readSettings({ institution: inst.id, ...ALL })
    assert.equal(s.institution, inst)
    assert.deepEqual(Object.keys(s.credentials).sort(), [...inst.fields].sort(), inst.id)
    for (const f of inst.fields) assert.equal(s.credentials[f], ALL[f])
    for (const f of inst.fields) assert.ok(s.secrets.includes(ALL[f]), f)
    assert.equal(s.secrets.length, inst.fields.length)
  }
})

test('missing and malformed', () => {
  refused({ institution: 'beinleumi', password: 'pw' }, 'field_missing', { field: 'username' })
  refused({ institution: 'beinleumi', username: '   ', password: 'pw' }, 'field_missing', { field: 'username' })
  refused({ institution: 'beinleumi', username: 'u', password: '' }, 'field_missing', { field: 'password' })
  refused({ institution: 'beinleumi', username: true, password: 'pw' }, 'field_malformed', { field: 'username' })
  refused({ institution: 'isracard', ...ALL, card6Digits: '12345' }, 'field_malformed', { field: 'card6Digits' })
  refused({ institution: 'isracard', ...ALL, card6Digits: '1234567' }, 'field_malformed', { field: 'card6Digits' })
  refused({ institution: 'isracard', ...ALL, card6Digits: '12345a' }, 'field_malformed', { field: 'card6Digits' })
  refused({ institution: 'isracard', ...ALL, id: '1234' }, 'field_malformed', { field: 'id' })
  refused({ institution: 'isracard', ...ALL, id: '1234567890' }, 'field_malformed', { field: 'id' })
  refused({ institution: 'yahav', ...ALL, nationalID: '12-345' }, 'field_malformed', { field: 'nationalID' })
  assert.equal(readSettings({ institution: 'isracard', ...ALL, id: '12345' }).credentials.id, '12345')
  refused({ institution: 'nope', ...ALL }, 'institution_not_supported', { institution: 'nope' })
  refused({ institution: 'oneZero', ...ALL }, 'institution_not_supported', { institution: 'oneZero' })
  refused({ ...ALL }, 'institution_not_supported', { institution: '' })
})

test('trims every field but the password', () => {
  const s = readSettings({ institution: 'beinleumi', username: '  user1  ', password: ' p w ' })
  assert.equal(s.credentials.username, 'user1')
  assert.equal(s.credentials.password, ' p w ')
  assert.equal(readSettings({ institution: 'isracard', ...ALL, card6Digits: ' 123456 ' }).credentials.card6Digits, '123456')
})

test('no window setting', () => {
  const s = readSettings({ institution: 'beinleumi', username: 'u', password: 'p', windowDays: '30' })
  assert.deepEqual(Object.keys(s.credentials).sort(), ['password', 'username'])
  assert.ok(!JSON.stringify(s).includes('windowDays'))
})

test('no value in an error', () => {
  const e = refused({ institution: 'isracard', ...ALL, card6Digits: '98765' }, 'field_malformed', { field: 'card6Digits' })
  assert.ok(!e.message.includes('98765'))
  assert.ok(!JSON.stringify(e.values).includes('98765'))
  assert.ok(!errorText(e).includes('98765'))
})
