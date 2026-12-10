/**
 * Supported ISO 4217 currencies and their minor-unit exponents.
 * Amounts are always stored as integer minor units (JPY: 1 = ¥1, USD: 1 = $0.01).
 */
export const CURRENCY_CODES = [
  'JPY',
  'USD',
  'EUR',
  'GBP',
  'CAD',
  'AUD',
  'NZD',
  'CHF',
  'SGD',
  'HKD',
  'KRW',
  'CNY',
] as const

export type CurrencyCode = (typeof CURRENCY_CODES)[number]

const EXPONENTS: Record<CurrencyCode, number> = {
  JPY: 0,
  KRW: 0,
  USD: 2,
  EUR: 2,
  GBP: 2,
  CAD: 2,
  AUD: 2,
  NZD: 2,
  CHF: 2,
  SGD: 2,
  HKD: 2,
  CNY: 2,
}

export function currencyExponent(currency: CurrencyCode): number {
  return EXPONENTS[currency]
}

export function isCurrencyCode(value: string): value is CurrencyCode {
  return (CURRENCY_CODES as readonly string[]).includes(value)
}
