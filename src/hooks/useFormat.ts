import { useMemo } from 'react'
import type { CurrencyCode } from '../domain/currency'
import { formatDate, formatMonth, type DateStyle, type ISODate, type ISOMonth } from '../domain/dates'
import { formatMoney, formatNumber, type FormatMoneyOptions } from '../domain/money'
import { useFinance } from '../state/financeContext'

/** Locale-bound formatters for the open document. */
export function useFormat() {
  const { data } = useFinance()
  const locale = data?.settings.locale ?? 'ja-JP'
  return useMemo(
    () => ({
      locale,
      money: (minor: number, currency: CurrencyCode, options?: FormatMoneyOptions) => formatMoney(minor, currency, locale, options),
      maybeMoney: (minor: number | null | undefined, currency: CurrencyCode, fallback = '未確定') =>
        minor === null || minor === undefined ? fallback : formatMoney(minor, currency, locale),
      number: (value: number, compact = false) => formatNumber(value, locale, compact),
      date: (value: ISODate, style: DateStyle = 'medium') => formatDate(value, locale, style),
      month: (value: ISOMonth) => formatMonth(value, locale),
    }),
    [locale],
  )
}
