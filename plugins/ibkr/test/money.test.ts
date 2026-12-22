import assert from 'node:assert/strict'
import { test } from 'node:test'
import { amountText, convert, decimalText, fitsGoaldyQuantity, product, quantity } from '../src/money.ts'
import { exact } from '../src/report.ts'

test('a foreign amount times its rate is rounded once, half away from zero', () => {
  assert.equal(convert(exact('11.04'), exact('1.085'), 'USD'), 11.98) // 11.9784
  assert.equal(convert(exact('1000'), exact('1.0850'), 'USD'), 1085)
  assert.equal(convert(exact('-0.45'), exact('1.085'), 'USD'), -0.49) // -0.48825
  // Rounded once: 0.004999 × 1.000101 is 0.0049995049…, so 0.00; never 0.005000 and then 0.01.
  assert.equal(convert(exact('0.004999'), exact('1.000101'), 'USD'), 0)
})

test('no negative zero; a currency with no minor unit or three', () => {
  assert.ok(Object.is(convert(exact('-0.001'), exact('1'), 'USD'), 0))
  assert.equal(convert(exact('1234.5'), exact('1'), 'JPY'), 1235)
  assert.equal(convert(exact('1.2345'), exact('1'), 'KWD'), 1.235)
})

test('a quantity keeps every digit the report gave', () => {
  assert.equal(quantity(exact('0.4994')), 0.4994)
  assert.equal(quantity(exact('25.5')), 25.5)
  assert.equal(quantity(exact('-3')), -3)
  assert.equal(quantity(exact('0.00012345')), 0.00012345)
  assert.equal(quantity(exact('0.0067123456')), 0.0067123456)
  assert.ok(Object.is(quantity(exact('-0')), 0))
})

test('a price times a rate keeps every digit; an amount times a rate is rounded once', () => {
  assert.equal(product(exact('0.0067123456'), exact('1')), 0.0067123456)
  assert.equal(product(exact('41'), exact('1.085')), 44.485)
  assert.equal(product(exact('0.0067123456'), exact('0.000271')), 0.0000018190456576)
  assert.equal(convert(exact('0.0067123456'), exact('1'), 'USD'), 0.01)
})

test('a rate with more than six decimals is used whole', () => {
  // 1000000 JPY-like units × 0.000027345678: a weak currency to a strong base.
  assert.equal(convert(exact('1000000'), exact('0.000027345678'), 'USD'), 27.35)
  assert.equal(convert(exact('1000000'), exact('0.000027344999'), 'USD'), 27.34)
})

test('decimal text and the six decimals Goaldy holds', () => {
  assert.equal(decimalText(exact('1.0850')), '1.085')
  assert.equal(decimalText(exact('1000')), '1000')
  assert.equal(fitsGoaldyQuantity(exact('0.123456')), true)
  assert.equal(fitsGoaldyQuantity(exact('0.00012345')), false)
})

test('an amount for a note shows every minor digit', () => {
  assert.equal(amountText(exact('12.5'), 'USD'), '12.50')
  assert.equal(amountText(exact('-1.88'), 'USD'), '-1.88')
  assert.equal(amountText(exact('1500'), 'JPY'), '1500')
})
