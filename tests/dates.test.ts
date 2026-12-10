import { describe, expect, it } from 'vitest'
import {
  addDays,
  addMonths,
  clampedDate,
  diffDays,
  isValidISODate,
  localISODate,
  weekdayOf,
} from '../src/domain/dates'

describe('calendar dates', () => {
  it('validates real calendar dates', () => {
    expect(isValidISODate('2024-02-29')).toBe(true)
    expect(isValidISODate('2025-02-29')).toBe(false)
    expect(isValidISODate('2026-13-01')).toBe(false)
    expect(isValidISODate('2026-1-01')).toBe(false)
  })

  it('adds days across month, year and DST boundaries without drifting', () => {
    expect(addDays('2026-01-31', 1)).toBe('2026-02-01')
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2026-03-08', 1)).toBe('2026-03-09') // US DST start
    expect(addDays('2026-03-10', -10)).toBe('2026-02-28')
    expect(diffDays('2026-03-01', '2026-03-31')).toBe(30)
  })

  it('clamps month days', () => {
    expect(clampedDate('2026-02', 31)).toBe('2026-02-28')
    expect(clampedDate('2028-02', 30)).toBe('2028-02-29')
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28')
  })

  it('uses the local calendar day, not UTC', () => {
    // 23:30 local time must still be the same local day regardless of the UTC offset.
    const lateEvening = new Date(2026, 2, 10, 23, 30)
    expect(localISODate(lateEvening)).toBe('2026-03-10')
    const earlyMorning = new Date(2026, 2, 10, 0, 15)
    expect(localISODate(earlyMorning)).toBe('2026-03-10')
  })

  it('computes weekdays from the calendar date', () => {
    expect(weekdayOf('2026-03-10')).toBe(2) // Tuesday
  })
})
