import {
  addDays,
  addMonthsToMonth,
  clampedDate,
  diffDays,
  maxDate,
  minDate,
  monthOf,
  parseISODate,
  toISOMonth,
  type ISODate,
} from './dates'
import type { Frequency } from './schema'

export interface RecurrenceSpec {
  frequency: Frequency
  startDate: ISODate
  /** Inclusive end date. */
  endDate?: ISODate
}

/**
 * Occurrence dates of a rule inside [from, to] (inclusive), generated only for that window.
 * - monthly: the start date's day of month, clamped to each month's last day (31 -> Feb 28/29 -> Mar 31; no drift)
 * - yearly: Feb 29 clamps to Feb 28 in non-leap years
 * - weekly: every 7 days from the start date
 */
export function occurrencesBetween(spec: RecurrenceSpec, from: ISODate, to: ISODate): ISODate[] {
  const limit = spec.endDate ? minDate(to, spec.endDate) : to
  const start = maxDate(from, spec.startDate)
  if (start > limit) return []
  const dates: ISODate[] = []

  switch (spec.frequency) {
    case 'weekly': {
      const weeks = Math.ceil(diffDays(spec.startDate, start) / 7)
      for (let date = addDays(spec.startDate, weeks * 7); date <= limit; date = addDays(date, 7)) {
        dates.push(date)
      }
      break
    }
    case 'monthly': {
      const anchorDay = parseISODate(spec.startDate).day
      const lastMonth = monthOf(limit)
      for (let month = monthOf(start); month <= lastMonth; month = addMonthsToMonth(month, 1)) {
        const date = clampedDate(month, anchorDay)
        if (date >= start && date <= limit) dates.push(date)
      }
      break
    }
    case 'yearly': {
      const { month, day } = parseISODate(spec.startDate)
      const lastYear = parseISODate(limit).year
      for (let year = parseISODate(start).year; year <= lastYear; year += 1) {
        const date = clampedDate(toISOMonth(year, month), day)
        if (date >= start && date <= limit) dates.push(date)
      }
      break
    }
  }
  return dates
}

/** Stable identity of one occurrence: rule ID + originally scheduled date. */
export function occurrenceKey(ruleId: string, scheduledDate: ISODate): string {
  return `${ruleId}:${scheduledDate}`
}

export function parseOccurrenceKey(key: string): { ruleId: string; date: ISODate } | null {
  const index = key.lastIndexOf(':')
  if (index <= 0) return null
  return { ruleId: key.slice(0, index), date: key.slice(index + 1) }
}

/** Next occurrence on or after `from`, searching up to ~2 years ahead. */
export function nextOccurrence(spec: RecurrenceSpec, from: ISODate): ISODate | null {
  return occurrencesBetween(spec, from, addDays(from, 800))[0] ?? null
}
