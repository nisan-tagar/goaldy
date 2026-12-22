/**
 * Exact money beyond `toMajor`: millionths times a rate, rounded once; quantities as numbers; an
 * amount as text for a note. Pure. Every value is an exact integer of millionths (`Micros`).
 */
import { PluginError } from '@goaldy/sdk/plugin'
import type { Micros } from './report.ts'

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

/** `value` of 10^-scale units rounded half away from zero to `digits`. */
function round(value: bigint, scale: number, digits: number): bigint {
  const step = 10n ** BigInt(scale - digits)
  const abs = value < 0n ? -value : value
  const r = (abs + step / 2n) / step
  return value < 0n ? -r : r
}

/**
 * `amount × rate` (both millionths) in major units of `currency`, rounded once to its minor unit,
 * half away from zero: a foreign amount in the base currency. Never negative zero.
 */
export function convert(amount: Micros, rate: Micros, currency: string): number {
  return convertSum([[amount, rate]], currency)
}

/** The sum of each `amount × rate`, rounded once: a trade's proceeds and its commission together. */
export function convertSum(terms: ReadonlyArray<readonly [amount: Micros, rate: Micros]>, currency: string): number {
  const digits = minorDigits(currency)
  const minor = round(terms.reduce((sum, [amount, rate]) => sum + amount * rate, 0n), 12, digits)
  return minor === 0n ? 0 : Number(text(minor, digits))
}

/** A quantity of shares as a number: millionths, exactly as the report gave them. */
export function quantity(value: Micros): number {
  return value === 0n ? 0 : Number(text(value, 6))
}

/** An amount of `currency` for a note: `12.50`, every minor digit shown. */
export function amountText(value: Micros, currency: string): string {
  const digits = minorDigits(currency)
  return text(round(value, 6, digits), digits)
}

