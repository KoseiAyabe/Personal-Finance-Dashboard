import { describe, expect, it } from 'vitest'
import { recurringItems } from '../src/domain/items'
import { overrideOccurrence, restoreOccurrence } from '../src/domain/mutations'
import { listPaymentItems } from '../src/domain/payments'
import { occurrenceKey, occurrencesBetween } from '../src/domain/recurrence'
import { account, baseData, rule } from './helpers'

describe('occurrencesBetween', () => {
  it('monthly on the 31st clamps to month end without drifting', () => {
    expect(occurrencesBetween({ frequency: 'monthly', startDate: '2026-01-31' }, '2026-01-01', '2026-04-30')).toEqual([
      '2026-01-31',
      '2026-02-28',
      '2026-03-31',
      '2026-04-30',
    ])
    expect(occurrencesBetween({ frequency: 'monthly', startDate: '2028-01-31' }, '2028-02-01', '2028-03-31')).toEqual([
      '2028-02-29',
      '2028-03-31',
    ])
  })

  it('yearly on Feb 29 clamps to Feb 28 in non-leap years', () => {
    expect(occurrencesBetween({ frequency: 'yearly', startDate: '2024-02-29' }, '2024-01-01', '2028-12-31')).toEqual([
      '2024-02-29',
      '2025-02-28',
      '2026-02-28',
      '2027-02-28',
      '2028-02-29',
    ])
  })

  it('weekly continues from the start date inside the requested window only', () => {
    expect(occurrencesBetween({ frequency: 'weekly', startDate: '2026-01-05' }, '2026-03-01', '2026-03-20')).toEqual([
      '2026-03-02',
      '2026-03-09',
      '2026-03-16',
    ])
  })

  it('includes an occurrence on the inclusive end date and nothing later', () => {
    const spec = { frequency: 'monthly' as const, startDate: '2026-01-15', endDate: '2026-03-15' }
    expect(occurrencesBetween(spec, '2026-01-01', '2026-12-31')).toEqual(['2026-01-15', '2026-02-15', '2026-03-15'])
  })

  it('returns nothing before the start date or for an empty window', () => {
    expect(occurrencesBetween({ frequency: 'monthly', startDate: '2026-06-01' }, '2026-01-01', '2026-05-31')).toEqual([])
    expect(occurrencesBetween({ frequency: 'monthly', startDate: '2026-01-01' }, '2026-05-01', '2026-04-01')).toEqual([])
  })
})

describe('occurrence overrides', () => {
  const data = baseData({
    accounts: [account({ id: 'a' })],
    recurringPayments: [rule({ id: 'r', accountId: 'a', startDate: '2026-01-20', amountMinor: 5000 })],
  })
  const theRule = data.recurringPayments[0]!

  it('editing an occurrence overrides it instead of duplicating it', () => {
    const edited = overrideOccurrence(data, theRule, '2026-03-20', { amountMinor: 7000, dueDate: '2026-03-23' })
    const items = listPaymentItems(edited, '2026-03-01', '2026-04-30').filter((item) => item.name === 'r')
    expect(items.map((item) => [item.date, item.amountMinor, item.source])).toEqual([
      ['2026-03-23', 7000, 'event'],
      ['2026-04-20', 5000, 'recurring'],
    ])
    // Editing the same occurrence again updates the same override.
    const editedTwice = overrideOccurrence(edited, theRule, '2026-03-20', { amountMinor: 8000 })
    expect(editedTwice.scheduledEvents).toHaveLength(1)
    expect(editedTwice.scheduledEvents[0]?.amountMinor).toBe(8000)
  })

  it('a cancelled occurrence is not regenerated', () => {
    const cancelled = overrideOccurrence(data, theRule, '2026-03-20', { status: 'cancelled' })
    const generated = recurringItems(cancelled, '2026-03-01', '2026-03-31')
    expect(generated).toHaveLength(0)
    const listed = listPaymentItems(cancelled, '2026-03-01', '2026-03-31')
    expect(listed).toHaveLength(1)
    expect(listed[0]?.status).toBe('cancelled')
    expect(listed[0]?.occurrenceKey).toBe(occurrenceKey('r', '2026-03-20'))
  })

  it('restoring removes the override and the generated occurrence returns', () => {
    const cancelled = overrideOccurrence(data, theRule, '2026-03-20', { status: 'cancelled' })
    const restored = restoreOccurrence(cancelled, occurrenceKey('r', '2026-03-20'))
    expect(recurringItems(restored, '2026-03-01', '2026-03-31')).toHaveLength(1)
  })

  it('inactive rules generate nothing', () => {
    const inactive = { ...data, recurringPayments: [{ ...theRule, active: false }] }
    expect(recurringItems(inactive, '2026-01-01', '2026-12-31')).toHaveLength(0)
  })
})
