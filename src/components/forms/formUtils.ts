import type { CurrencyCode } from '../../domain/currency'
import { isValidISODate } from '../../domain/dates'
import { parseMoneyInput } from '../../domain/money'
import { MONEY_ERRORS } from '../../i18n/ja'

export type Errors = Record<string, string>

export function parseRequiredMoney(text: string, currency: CurrencyCode, options: { allowNegative?: boolean } = {}) {
  const result = parseMoneyInput(text, currency)
  if (!result.ok) return { minor: null, error: MONEY_ERRORS[result.error] }
  if (!options.allowNegative && result.minor < 0) return { minor: null, error: '0 以上の金額を入力してください' }
  return { minor: result.minor, error: null }
}

/** Empty input = unknown amount (null), never zero. */
export function parseOptionalMoney(text: string, currency: CurrencyCode) {
  if (text.trim() === '') return { minor: null, error: null }
  return parseRequiredMoney(text, currency)
}

export function validateDate(value: string, label = '日付'): string | null {
  if (!value) return `${label}を入力してください`
  return isValidISODate(value) ? null : `${label}が正しくありません`
}

export function parseRate(text: string): { rate: number | null; error: string | null } {
  const normalized = text.trim().replace(/,/g, '')
  if (normalized === '') return { rate: null, error: null }
  const rate = Number(normalized)
  if (!Number.isFinite(rate) || rate <= 0) return { rate: null, error: '正の数値を入力してください' }
  return { rate, error: null }
}

export function trimOrUndefined(value: string): string | undefined {
  const trimmed = value.trim()
  return trimmed === '' ? undefined : trimmed
}

export const DAY_OPTIONS = Array.from({ length: 31 }, (_, i) => i + 1)
