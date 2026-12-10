/**
 * Calendar-date helpers. Dates are `YYYY-MM-DD` strings representing a local calendar day.
 * All arithmetic uses UTC internally so that timezone or DST changes never move a date.
 */
export type ISODate = string
/** `YYYY-MM` */
export type ISOMonth = string

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/
const MONTH_RE = /^(\d{4})-(\d{2})$/
const DAY_MS = 86_400_000

export interface DateParts {
  year: number
  month: number
  day: number
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

export function isValidISODate(value: string): boolean {
  const match = DATE_RE.exec(value)
  if (!match) return false
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  return month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month)
}

export function isValidISOMonth(value: string): boolean {
  const match = MONTH_RE.exec(value)
  if (!match) return false
  const month = Number(match[2])
  return month >= 1 && month <= 12
}

export function parseISODate(value: ISODate): DateParts {
  const match = DATE_RE.exec(value)
  if (!match || !isValidISODate(value)) throw new Error(`Invalid date: ${value}`)
  return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) }
}

function pad(value: number, length = 2): string {
  return String(value).padStart(length, '0')
}

export function toISODate(year: number, month: number, day: number): ISODate {
  return `${pad(year, 4)}-${pad(month)}-${pad(day)}`
}

export function toISOMonth(year: number, month: number): ISOMonth {
  return `${pad(year, 4)}-${pad(month)}`
}

function toUTC(value: ISODate): number {
  const { year, month, day } = parseISODate(value)
  return Date.UTC(year, month - 1, day)
}

function fromUTC(ms: number): ISODate {
  const date = new Date(ms)
  return toISODate(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate())
}

export function addDays(value: ISODate, days: number): ISODate {
  return fromUTC(toUTC(value) + days * DAY_MS)
}

/** Whole days from `from` to `to` (positive when `to` is later). */
export function diffDays(from: ISODate, to: ISODate): number {
  return Math.round((toUTC(to) - toUTC(from)) / DAY_MS)
}

export function compareDates(a: ISODate, b: ISODate): number {
  return a < b ? -1 : a > b ? 1 : 0
}

export function minDate(a: ISODate, b: ISODate): ISODate {
  return a <= b ? a : b
}

export function maxDate(a: ISODate, b: ISODate): ISODate {
  return a >= b ? a : b
}

export function monthOf(value: ISODate): ISOMonth {
  return value.slice(0, 7)
}

export function parseISOMonth(value: ISOMonth): { year: number; month: number } {
  const match = MONTH_RE.exec(value)
  if (!match || !isValidISOMonth(value)) throw new Error(`Invalid month: ${value}`)
  return { year: Number(match[1]), month: Number(match[2]) }
}

export function addMonthsToMonth(value: ISOMonth, months: number): ISOMonth {
  const { year, month } = parseISOMonth(value)
  const index = year * 12 + (month - 1) + months
  return toISOMonth(Math.floor(index / 12), (index % 12) + 1)
}

export function diffMonths(from: ISOMonth, to: ISOMonth): number {
  const a = parseISOMonth(from)
  const b = parseISOMonth(to)
  return (b.year - a.year) * 12 + (b.month - a.month)
}

/** Day `day` of the given month, clamped to the month's last day (e.g. 31 -> Feb 28/29). */
export function clampedDate(month: ISOMonth, day: number): ISODate {
  const { year, month: m } = parseISOMonth(month)
  return toISODate(year, m, Math.min(day, daysInMonth(year, m)))
}

export function firstDayOfMonth(month: ISOMonth): ISODate {
  return `${month}-01`
}

export function lastDayOfMonth(month: ISOMonth): ISODate {
  const { year, month: m } = parseISOMonth(month)
  return toISODate(year, m, daysInMonth(year, m))
}

/** Adds calendar months to a date, clamping the day of month. */
export function addMonths(value: ISODate, months: number): ISODate {
  const { day } = parseISODate(value)
  return clampedDate(addMonthsToMonth(monthOf(value), months), day)
}

/** 0 = Sunday ... 6 = Saturday */
export function weekdayOf(value: ISODate): number {
  return new Date(toUTC(value)).getUTCDay()
}

/** The user's local calendar date for the given instant (never UTC-midnight parsing). */
export function localISODate(now: Date): ISODate {
  return toISODate(now.getFullYear(), now.getMonth() + 1, now.getDate())
}

export function monthsInRange(from: ISOMonth, to: ISOMonth): ISOMonth[] {
  const months: ISOMonth[] = []
  for (let m = from; m <= to; m = addMonthsToMonth(m, 1)) months.push(m)
  return months
}

const dateFormatterCache = new Map<string, Intl.DateTimeFormat>()

/** short: 2026/03/10 · medium: 2026年3月10日 · monthDay: 3/10(火) · numeric: 3/10 */
export type DateStyle = 'short' | 'medium' | 'monthDay' | 'numeric'

/** Locale-aware display of a calendar date without timezone shifts. */
export function formatDate(value: ISODate, locale: string, style: DateStyle = 'medium'): string {
  const key = `${locale}|${style}`
  let formatter = dateFormatterCache.get(key)
  if (!formatter) {
    const options: Intl.DateTimeFormatOptions =
      style === 'short'
        ? { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'UTC' }
        : style === 'monthDay'
          ? { month: 'numeric', day: 'numeric', weekday: 'short', timeZone: 'UTC' }
          : style === 'numeric'
            ? { month: 'numeric', day: 'numeric', timeZone: 'UTC' }
            : { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' }
    formatter = new Intl.DateTimeFormat(locale, options)
    dateFormatterCache.set(key, formatter)
  }
  return formatter.format(new Date(toUTC(value)))
}

export function formatMonth(value: ISOMonth, locale: string): string {
  const { year, month } = parseISOMonth(value)
  return new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'long', timeZone: 'UTC' }).format(
    new Date(Date.UTC(year, month - 1, 1)),
  )
}

export function formatTimestamp(value: string, locale: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat(locale, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}
