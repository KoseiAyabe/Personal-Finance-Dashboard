import { currencyExponent, type CurrencyCode } from './currency'

/**
 * FX rates: base-currency major units per ONE major unit of the source currency.
 * Example with base JPY: { CAD: 100 } means 1.00 CAD = ¥100.
 */
export type RatesToBase = Partial<Record<CurrencyCode, number>>

export function isSafeMinor(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value)
}

/**
 * Round half away from zero after removing binary floating-point noise.
 * This is the single rounding policy used for every currency conversion.
 */
export function roundHalfAwayFromZero(value: number): number {
  const cleaned = Number(value.toPrecision(15))
  const rounded = Math.sign(cleaned) * Math.round(Math.abs(cleaned))
  return rounded === 0 ? 0 : rounded
}

export function rateFor(currency: CurrencyCode, base: CurrencyCode, rates: RatesToBase): number | null {
  if (currency === base) return 1
  const rate = rates[currency]
  return typeof rate === 'number' && Number.isFinite(rate) && rate > 0 ? rate : null
}

function scaleByPowerOfTen(value: number, power: number): number {
  return power >= 0 ? value * 10 ** power : value / 10 ** -power
}

/** Unrounded conversion between any two currencies via the base currency. Null if a rate is missing. */
export function convertMinorExact(
  minor: number,
  from: CurrencyCode,
  to: CurrencyCode,
  base: CurrencyCode,
  rates: RatesToBase,
): number | null {
  if (from === to) return minor
  const fromRate = rateFor(from, base, rates)
  const toRate = rateFor(to, base, rates)
  if (fromRate === null || toRate === null) return null
  const majorRatio = (minor * fromRate) / toRate
  return scaleByPowerOfTen(majorRatio, currencyExponent(to) - currencyExponent(from))
}

/** Converted and rounded once to the target currency's minor units. */
export function convertMinor(
  minor: number,
  from: CurrencyCode,
  to: CurrencyCode,
  base: CurrencyCode,
  rates: RatesToBase,
): number | null {
  const exact = convertMinorExact(minor, from, to, base, rates)
  return exact === null ? null : roundHalfAwayFromZero(exact)
}

export interface MoneyAmount {
  minor: number
  currency: CurrencyCode
}

export interface ConvertedSum {
  /** Rounded total, or null when any component could not be converted. */
  totalMinor: number | null
  /** Rounded total of the components that could be converted. */
  knownMinor: number
  missingCurrencies: CurrencyCode[]
}

/**
 * Aggregate policy: convert each component without rounding, sum, then round ONCE.
 * A missing rate never silently becomes zero: the total is reported as null.
 */
export function sumConverted(
  amounts: MoneyAmount[],
  to: CurrencyCode,
  base: CurrencyCode,
  rates: RatesToBase,
): ConvertedSum {
  let exact = 0
  const missing = new Set<CurrencyCode>()
  for (const amount of amounts) {
    const converted = convertMinorExact(amount.minor, amount.currency, to, base, rates)
    if (converted === null) missing.add(amount.currency)
    else exact += converted
  }
  const knownMinor = roundHalfAwayFromZero(exact)
  return {
    totalMinor: missing.size === 0 ? knownMinor : null,
    knownMinor,
    missingCurrencies: [...missing],
  }
}

export function minorToMajor(minor: number, currency: CurrencyCode): number {
  return scaleByPowerOfTen(minor, -currencyExponent(currency))
}

export type MoneyParseError = 'empty' | 'invalid' | 'precision' | 'range'
export type MoneyParseResult = { ok: true; minor: number } | { ok: false; error: MoneyParseError }

const FULL_WIDTH_MAP: Record<string, string> = {
  '．': '.',
  '，': ',',
  '－': '-',
  '−': '-',
  '＋': '+',
  '　': ' ',
}

function normalizeInput(input: string): string {
  return input
    .replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/[．，－−＋　]/g, (ch) => FULL_WIDTH_MAP[ch] ?? ch)
    .replace(/[\s,_'’]/g, '')
    .replace(/^([+-]?)[¥￥$€£]/, '$1')
}

/**
 * Parse user input such as "1,234", "-50", "12.30" into integer minor units
 * without floating-point arithmetic. Rejects more decimals than the currency allows.
 */
export function parseMoneyInput(input: string, currency: CurrencyCode): MoneyParseResult {
  const normalized = normalizeInput(input)
  if (normalized === '') return { ok: false, error: 'empty' }
  const match = /^([+-]?)(\d*)(?:\.(\d*))?$/.exec(normalized)
  if (!match) return { ok: false, error: 'invalid' }
  const [, sign = '', intPart = '', rawFraction = ''] = match
  if (intPart === '' && rawFraction === '') return { ok: false, error: 'invalid' }
  const exponent = currencyExponent(currency)
  const fraction = rawFraction.replace(/0+$/, '')
  if (fraction.length > exponent) return { ok: false, error: 'precision' }
  const digits = (intPart || '0') + fraction.padEnd(exponent, '0')
  const magnitude = Number(digits)
  if (!Number.isSafeInteger(magnitude)) return { ok: false, error: 'range' }
  const minor = sign === '-' ? -magnitude : magnitude
  return { ok: true, minor: minor === 0 ? 0 : minor }
}

/** Exact plain decimal string for form inputs, e.g. 123456 CAD -> "1234.56". */
export function formatMinorPlain(minor: number, currency: CurrencyCode): string {
  const exponent = currencyExponent(currency)
  const negative = minor < 0
  const digits = Math.abs(minor).toString()
  if (exponent === 0) return (negative ? '-' : '') + digits
  const padded = digits.padStart(exponent + 1, '0')
  const integer = padded.slice(0, -exponent)
  const fraction = padded.slice(-exponent)
  return `${negative ? '-' : ''}${integer}.${fraction}`
}

const formatterCache = new Map<string, Intl.NumberFormat>()

function getFormatter(key: string, factory: () => Intl.NumberFormat): Intl.NumberFormat {
  let formatter = formatterCache.get(key)
  if (!formatter) {
    formatter = factory()
    formatterCache.set(key, formatter)
  }
  return formatter
}

export interface FormatMoneyOptions {
  signDisplay?: 'auto' | 'always' | 'exceptZero'
  compact?: boolean
}

const MINUS = '\u2212'

export function formatMoney(
  minor: number,
  currency: CurrencyCode,
  locale: string,
  options: FormatMoneyOptions = {},
): string {
  const exponent = currencyExponent(currency)
  const { signDisplay = 'auto', compact = false } = options
  const key = `${locale}|${currency}|${signDisplay}|${compact}`
  const formatter = getFormatter(
    key,
    () =>
      new Intl.NumberFormat(locale, {
        style: 'currency',
        currency,
        signDisplay,
        ...(compact
          ? { notation: 'compact', maximumFractionDigits: 1 }
          : { minimumFractionDigits: exponent, maximumFractionDigits: exponent }),
      }),
  )
  // Typographic minus (U+2212) so negative amounts match the "−" used in payment lists.
  return formatter.format(minorToMajor(minor, currency)).replace('￥', '¥').replaceAll('-', MINUS)
}

/** Plain grouped number without currency symbol (for compact axis ticks). */
export function formatNumber(value: number, locale: string, compact = false): string {
  const key = `${locale}|number|${compact}`
  const formatter = getFormatter(
    key,
    () =>
      new Intl.NumberFormat(locale, compact ? { notation: 'compact', maximumFractionDigits: 1 } : {}),
  )
  return formatter.format(value).replaceAll('-', MINUS)
}
