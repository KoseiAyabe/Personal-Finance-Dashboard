import { describe, expect, it } from 'vitest'
import { computeFunding, type AccountFunding, type FundingOptions } from '../src/domain/funding'
import type { FinanceData } from '../src/domain/schema'
import { TODAY, account, baseData, bill, card, event, rule, snapshot } from './helpers'

const options: FundingOptions = { today: TODAY, horizonDays: 30, mode: 'conservative' }

function fundingFor(data: FinanceData, accountId = 'a', opts = options): AccountFunding {
  const result = computeFunding(data, opts).find((r) => r.account.id === accountId)
  if (!result) throw new Error('no result')
  return result
}

const bank = account({ id: 'a', name: 'Bank A' })
const creditCard = card({ id: 'c', paymentAccountId: 'a', closingDay: 15, paymentDay: 10 })

describe('funding alerts', () => {
  it('cumulative projection: 30,000 then 25,000 against 40,000 needs 15,000', () => {
    const data = baseData({
      accounts: [bank],
      cards: [creditCard],
      balanceHistory: [snapshot('s', '2026-03-09', { a: 40000 })],
      cardBills: [
        bill({ id: 'b1', cardId: 'c', paymentAccountId: 'a', billingMonth: '2026-01', dueDate: '2026-03-12', amountMinor: 30000 }),
        bill({ id: 'b2', cardId: 'c', paymentAccountId: 'a', billingMonth: '2026-02', dueDate: '2026-03-20', amountMinor: 25000 }),
      ],
    })
    const result = fundingFor(data)
    expect(result.days.map((d) => [d.date, d.balanceMinor])).toEqual([
      ['2026-03-12', 10000],
      ['2026-03-20', -15000],
    ])
    expect(result.shortageDate).toBe('2026-03-20')
    expect(result.fundingNeededMinor).toBe(15000)
    expect(result.severity).toBe('planned') // 10 days away, beyond alertDays (7)
  })

  it('same-day bills are combined regardless of order', () => {
    const make = (first: number, second: number) =>
      baseData({
        accounts: [bank],
        balanceHistory: [snapshot('s', '2026-03-09', { a: 40000 })],
        scheduledEvents: [
          event({ id: 'e1', accountId: 'a', dueDate: '2026-03-12', amountMinor: first }),
          event({ id: 'e2', accountId: 'a', dueDate: '2026-03-12', amountMinor: second }),
        ],
      })
    for (const data of [make(30000, 25000), make(25000, 30000)]) {
      const result = fundingFor(data)
      expect(result.days).toHaveLength(1)
      expect(result.days[0]?.balanceMinor).toBe(-15000)
      expect(result.fundingNeededMinor).toBe(15000)
      expect(result.severity).toBe('critical') // 2 days away <= criticalDays (3)
    }
  })

  it('severity follows criticalDays / alertDays thresholds', () => {
    const at = (dueDate: string) =>
      fundingFor(
        baseData({
          accounts: [bank],
          balanceHistory: [snapshot('s', '2026-03-09', { a: 1000 })],
          scheduledEvents: [event({ id: 'e', accountId: 'a', dueDate, amountMinor: 5000 })],
        }),
      ).severity
    expect(at('2026-03-13')).toBe('critical') // 3 days
    expect(at('2026-03-17')).toBe('warning') // 7 days
    expect(at('2026-03-25')).toBe('planned') // 15 days
  })

  it('an unknown bill amount needs review and is never treated as funded or zero', () => {
    const data = baseData({
      accounts: [bank],
      cards: [creditCard],
      balanceHistory: [snapshot('s', '2026-03-09', { a: 40000 })],
      cardBills: [bill({ id: 'b', cardId: 'c', paymentAccountId: 'a', amountMinor: null, status: 'estimated' })],
    })
    const result = fundingFor(data)
    expect(result.severity).toBe('review')
    expect(result.reasons).toContain('unknownAmount')
    expect(result.confidence).toBe('incomplete')
    expect(result.days[0]?.hasUnknown).toBe(true)
  })

  it('card subscription 1,000 with a confirmed 12,000 bill deducts 12,000 only', () => {
    const data = baseData({
      accounts: [bank],
      cards: [creditCard],
      balanceHistory: [snapshot('s', '2026-03-09', { a: 50000 })],
      recurringPayments: [rule({ id: 'sub', route: 'card', cardId: 'c', amountMinor: 1000, startDate: '2026-01-05' })],
      cardBills: [
        bill({ id: 'b', cardId: 'c', paymentAccountId: 'a', billingMonth: '2026-02', dueDate: '2026-03-10', amountMinor: 12000 }),
      ],
    })
    const result = fundingFor(data, 'a', { ...options, horizonDays: 20 })
    const flows = result.days.flatMap((d) => d.flows)
    expect(flows.map((f) => [f.item.source, f.deltaMinor])).toEqual([['bill', -12000]])
    expect(result.lowestBalanceMinor).toBe(38000)
    expect(result.severity).toBe('funded')
  })

  it('a paid bill already reflected in the latest observation is not deducted again', () => {
    const data = baseData({
      accounts: [bank],
      cards: [creditCard],
      balanceHistory: [snapshot('s', '2026-03-09', { a: 40000 })],
      cardBills: [
        bill({ id: 'b', cardId: 'c', paymentAccountId: 'a', dueDate: '2026-03-08', status: 'paid', paidDate: '2026-03-08', amountMinor: 30000 }),
      ],
    })
    const result = fundingFor(data)
    expect(result.days).toHaveLength(0)
    expect(result.lowestBalanceMinor).toBe(40000)
  })

  it('a paid bill after the latest observation is deducted once until reconciled', () => {
    const data = baseData({
      accounts: [bank],
      cards: [creditCard],
      balanceHistory: [snapshot('s', '2026-03-05', { a: 40000 })],
      cardBills: [
        bill({ id: 'b', cardId: 'c', paymentAccountId: 'a', dueDate: '2026-03-08', status: 'paid', paidDate: '2026-03-08', amountMinor: 30000 }),
      ],
    })
    const result = fundingFor(data)
    expect(result.days.map((d) => [d.date, d.balanceMinor])).toEqual([['2026-03-08', 10000]])
    expect(result.days[0]?.flows[0]?.flags).toContain('paidAfterObservation')
  })

  it('an unpaid bill due before the observation is flagged for reconciliation and deducted conservatively', () => {
    const data = baseData({
      accounts: [bank],
      cards: [creditCard],
      balanceHistory: [snapshot('s', '2026-03-09', { a: 40000 })],
      cardBills: [bill({ id: 'b', cardId: 'c', paymentAccountId: 'a', dueDate: '2026-03-06', amountMinor: 30000 })],
    })
    const result = fundingFor(data)
    expect(result.reasons).toEqual(expect.arrayContaining(['overdue', 'needsReconciliation']))
    expect(result.severity).toBe('critical')
    expect(result.days[0]).toMatchObject({ date: '2026-03-09', balanceMinor: 10000 })
  })

  it('conservative mode excludes unconfirmed income; forecast mode includes it', () => {
    const data = baseData({
      accounts: [bank],
      balanceHistory: [snapshot('s', '2026-03-09', { a: 10000 })],
      scheduledEvents: [
        event({ id: 'income', accountId: 'a', direction: 'income', dueDate: '2026-03-11', amountMinor: 50000, status: 'planned' }),
        event({ id: 'rent', accountId: 'a', dueDate: '2026-03-12', amountMinor: 30000 }),
      ],
    })
    const conservative = fundingFor(data)
    expect(conservative.fundingNeededMinor).toBe(20000)
    expect(conservative.excludedInflows).toHaveLength(1)
    const forecast = fundingFor(data, 'a', { ...options, mode: 'forecast' })
    expect(forecast.fundingNeededMinor).toBe(0)
    expect(forecast.severity).toBe('funded')
  })

  it('recurring income counts in conservative mode only when marked as confirmed income', () => {
    const salary = rule({ id: 'salary', direction: 'income', accountId: 'a', amountMinor: 50000, startDate: '2026-01-11' })
    const rent = event({ id: 'rent', accountId: 'a', dueDate: '2026-03-12', amountMinor: 30000 })
    const expected = baseData({ accounts: [bank], balanceHistory: [snapshot('s', '2026-03-09', { a: 10000 })], recurringPayments: [salary], scheduledEvents: [rent] })
    expect(fundingFor(expected).fundingNeededMinor).toBe(20000)
    const confirmed = { ...expected, recurringPayments: [{ ...salary, confirmedIncome: true }] }
    expect(fundingFor(confirmed).fundingNeededMinor).toBe(0)
    expect(fundingFor(confirmed).excludedInflows).toHaveLength(0)
  })

  it('a missing balance observation needs review', () => {
    const data = baseData({
      accounts: [bank],
      scheduledEvents: [event({ id: 'e', accountId: 'a', dueDate: '2026-03-20' })],
    })
    const result = fundingFor(data)
    expect(result.severity).toBe('review')
    expect(result.reasons).toContain('noBalance')
  })

  it('a stale balance needs review even when the known amounts look funded', () => {
    const data = baseData({
      accounts: [bank],
      balanceHistory: [snapshot('s', '2026-01-01', { a: 100000 })],
      scheduledEvents: [event({ id: 'e', accountId: 'a', dueDate: '2026-03-20' })],
    })
    const result = fundingFor(data)
    expect(result.severity).toBe('review')
    expect(result.reasons).toContain('staleBalance')
  })

  it('recurring account debits after the observation are deducted; earlier ones are assumed reflected', () => {
    const data = baseData({
      accounts: [bank],
      balanceHistory: [snapshot('s', '2026-03-01', { a: 100000 })],
      recurringPayments: [rule({ id: 'rent', accountId: 'a', amountMinor: 80000, startDate: '2026-01-27' })],
    })
    const result = fundingFor(data, 'a', { ...options, horizonDays: 60 })
    expect(result.days.map((d) => [d.date, d.balanceMinor])).toEqual([
      ['2026-03-27', 20000],
      ['2026-04-27', -60000],
    ])
    expect(result.fundingNeededMinor).toBe(60000)
  })

  it('a card without closing day asks for the bill instead of guessing', () => {
    const data = baseData({
      accounts: [bank],
      cards: [card({ id: 'u', paymentAccountId: 'a' })],
      balanceHistory: [snapshot('s', '2026-03-09', { a: 100000 })],
      recurringPayments: [rule({ id: 'm', route: 'card', cardId: 'u', startDate: '2026-01-12' })],
    })
    const result = fundingFor(data)
    expect(result.reasons).toContain('cardBillNeeded')
    expect(result.severity).toBe('review')
  })

  it('funded only when complete', () => {
    const data = baseData({
      accounts: [bank],
      balanceHistory: [snapshot('s', '2026-03-09', { a: 100000 })],
      scheduledEvents: [event({ id: 'e', accountId: 'a', dueDate: '2026-03-20', amountMinor: 5000 })],
    })
    const result = fundingFor(data)
    expect(result.severity).toBe('funded')
    expect(result.confidence).toBe('complete')
  })
})
