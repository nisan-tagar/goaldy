/**
 * Exact money beyond `toMajor`: an amount times a rate, rounded once; quantities and prices with
 * every digit the report gave; an amount as text for a note. Pure. Every value is an exact integer
 * of 10^-18 (`Exact`); a product of two is exact at 10^-36.
 */
import { PluginError } from '@goaldy/sdk/plugin'
import { SCALE, type Exact } from './report.ts'

const digitsCache = new Map<string, number>()
/** The currency's minor-unit digits, as `Intl` gives them (USD 2, JPY 0, KWD 3). */
export function minorDigits(currency: string): number {
  let d = digitsCache.get(currency)
  if (d === undefined) {
    try {
      d = new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2
    } catch {
      throw new PluginError('plugin-error', `"${currency.slice(0, 12)}" is not a currency code.`)
    }
    digitsCache.set(currency, d)
  }
  return d
}

/** An integer of 10^-scale units as decimal text, with every digit kept. */
function text(value: bigint, scale: number): string {
  const abs = value < 0n ? -value : value
  const digits = abs.toString().padStart(scale + 1, '0')
  const whole = scale === 0 ? digits : digits.slice(0, -scale)
  const fraction = scale === 0 ? '' : digits.slice(-scale)
  return `${value < 0n ? '-' : ''}${whole}${fraction ? `.${fraction}` : ''}`
}

/** An integer of 10^-scale units as the shortest exact decimal text: `0.00012345`, `25.5`, `-3`. */
function shortText(value: bigint, scale: number): string {
  if (value === 0n) return '0'
  const t = text(value, scale)
  return t.includes('.') ? t.replace(/0+$/, '').replace(/\.$/, '') : t
}

/** `value` of 10^-scale units rounded half away from zero to `digits`. */
function round(value: bigint, scale: number, digits: number): bigint {
  const step = 10n ** BigInt(scale - digits)
  const abs = value < 0n ? -value : value
  const r = (abs + step / 2n) / step
  return value < 0n ? -r : r
}

/**
 * `amount × rate` in major units of `currency`, rounded once to its minor unit, half away from
 * zero: a foreign amount in the base currency. Never negative zero.
 */
export function convert(amount: Exact, rate: Exact, currency: string): number {
  return convertSum([[amount, rate]], currency)
}

/** The sum of each `amount × rate`, rounded once: a trade's proceeds and its commission together. */
export function convertSum(terms: ReadonlyArray<readonly [amount: Exact, rate: Exact]>, currency: string): number {
  const digits = minorDigits(currency)
  const minor = round(terms.reduce((sum, [amount, rate]) => sum + amount * rate, 0n), 2 * SCALE, digits)
  return minor === 0n ? 0 : Number(text(minor, digits))
}

/**
 * A quantity or a price as the number a request carries, from every digit the report gave
 * (`0.00012345` stays `0.00012345`): never rounded here. Never negative zero.
 */
export function decimal(value: Exact): number {
  return Number(shortText(value, SCALE))
}

/** A quantity of shares, every digit kept. */
export const quantity = decimal

/** `value × rate` with every digit kept (a price in the base currency), not rounded. */
export function product(value: Exact, rate: Exact): number {
  return Number(shortText(value * rate, 2 * SCALE))
}

/** An exact value as the shortest decimal text, for a note: `1.085`, `1000`. */
export function decimalText(value: Exact): string {
  return shortText(value, SCALE)
}

/** Goaldy holds a quantity to six decimals and refuses more (`shares` in its trades query). */
export const QUANTITY_DECIMALS = 6
const QUANTITY_STEP = 10n ** BigInt(SCALE - QUANTITY_DECIMALS)

/** Whether Goaldy can hold this quantity as it is: six decimals or fewer. */
export function fitsGoaldyQuantity(value: Exact): boolean {
  return value % QUANTITY_STEP === 0n
}

/** An amount of `currency` for a note: `12.50`, every minor digit shown. */
export function amountText(value: Exact, currency: string): string {
  const digits = minorDigits(currency)
  return text(round(value, SCALE, digits), digits)
}
