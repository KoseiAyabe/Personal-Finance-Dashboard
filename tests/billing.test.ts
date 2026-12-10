import { describe, expect, it } from 'vitest'
import {
  billingMonthForCharge,
  billingMonthsDueBetween,
  billingPeriod,
  defaultDueDate,
  estimatedCardBills,
  unmappedCardCharges,
} from '../src/domain/billing'
import { account, baseData, bill, card, rule } from './helpers'

const card15 = card({ id: 'c', paymentAccountId: 'a', closingDay: 15, paymentDay: 10, paymentMonthOffset: 1 })
const cardEom = card({ id: 'e', paymentAccountId: 'a', closingDay: 31, paymentDay: 27, paymentMonthOffset: 1 })

describe('billing period mapping', () => {
  it('maps charge dates to the statement closing month', () => {
    expect(billingMonthForCharge(card15, '2026-03-15')).toBe('2026-03')
    expect(billingMonthForCharge(card15, '2026-03-16')).toBe('2026-04')
    expect(billingMonthForCharge(cardEom, '2026-02-28')).toBe('2026-02')
    expect(billingMonthForCharge(cardEom, '2026-03-01')).toBe('2026-03')
  })

  it('returns null when the card has no closing day', () => {
    expect(billingMonthForCharge(card({ id: 'x', paymentAccountId: 'a' }), '2026-03-01')).toBeNull()
  })

  it('computes default due dates with the month offset, clamping the day', () => {
    expect(defaultDueDate(card15, '2026-02')).toBe('2026-03-10')
    expect(defaultDueDate({ ...cardEom, paymentDay: 31 }, '2026-01')).toBe('2026-02-28')
  })

  it('computes the inclusive billing period', () => {
    expect(billingPeriod(card15, '2026-03')).toEqual({ start: '2026-02-16', end: '2026-03-15' })
    expect(billingPeriod(cardEom, '2026-03')).toEqual({ start: '2026-03-01', end: '2026-03-31' })
    expect(billingPeriod(cardEom, '2026-02')).toEqual({ start: '2026-02-01', end: '2026-02-28' })
  })

  it('finds billing months due inside a window', () => {
    expect(billingMonthsDueBetween(card15, '2026-03-01', '2026-04-30')).toEqual(['2026-02', '2026-03'])
  })
})

describe('estimated card bills', () => {
  const data = baseData({
    accounts: [account({ id: 'a' })],
    cards: [card15],
    recurringPayments: [
      rule({ id: 'sub', route: 'card', cardId: 'c', amountMinor: 1000, startDate: '2026-01-05' }),
      rule({ id: 'usd', route: 'card', cardId: 'c', amountMinor: 2000, currency: 'USD', startDate: '2026-01-05' }),
    ],
    exchangeRates: { asOfDate: '2026-03-01', ratesToBase: { JPY: 1, USD: 150 } },
  })

  it('estimates a bill from card-linked recurring charges, converted to the card currency', () => {
    const bills = estimatedCardBills(data, '2026-03-01', '2026-03-31')
    expect(bills).toHaveLength(1)
    expect(bills[0]).toMatchObject({
      billingMonth: '2026-02',
      date: '2026-03-10',
      amountMinor: 1000 + 3000,
      certainty: 'estimated',
      accountId: 'a',
      estimateChargeCount: 2,
    })
  })

  it('an explicit bill for the billing month replaces the estimate', () => {
    const withBill = {
      ...data,
      cardBills: [bill({ id: 'b', cardId: 'c', paymentAccountId: 'a', billingMonth: '2026-02', amountMinor: 12000 })],
    }
    expect(estimatedCardBills(withBill, '2026-03-01', '2026-03-31')).toHaveLength(0)
  })

  it('a missing FX rate makes the estimate unknown, not zero', () => {
    const noRate = { ...data, exchangeRates: { asOfDate: '2026-03-01', ratesToBase: { JPY: 1 } } }
    const [estimate] = estimatedCardBills(noRate, '2026-03-01', '2026-03-31')
    expect(estimate?.amountMinor).toBeNull()
    expect(estimate?.certainty).toBe('unknown')
  })

  it('charges on cards without a closing day are reported separately, never guessed', () => {
    const unmappedCard = card({ id: 'u', paymentAccountId: 'a' })
    const unmapped = {
      ...data,
      cards: [unmappedCard],
      recurringPayments: [rule({ id: 'm', route: 'card', cardId: 'u', startDate: '2026-01-12' })],
    }
    expect(estimatedCardBills(unmapped, '2026-03-01', '2026-04-30')).toHaveLength(0)
    expect(unmappedCardCharges(unmapped, '2026-03-01', '2026-03-31').map((i) => i.date)).toEqual(['2026-03-12'])
  })
})
