import { describe, expect, it } from 'vitest'
import { projectDebt } from '../src/domain/debts'
import { computeForecast, forecastMonthList, type ForecastOptions } from '../src/domain/forecast'
import { emergencyFund, goalProgress } from '../src/domain/goals'
import type { Debt, FinanceData, Goal } from '../src/domain/schema'
import { TODAY, account, baseData, bill, card, event, rule, snapshot } from './helpers'

const conservative: ForecastOptions = { today: TODAY, months: 1, scenario: 'conservative' }

function debt(overrides: Partial<Debt> & { id: string }): Debt {
  return { name: overrides.id, currency: 'JPY', outstandingPrincipalMinor: 100000, asOfDate: '2026-03-01', ...overrides }
}

function goal(overrides: Partial<Goal> & { id: string }): Goal {
  return { name: overrides.id, targetMinor: 100000, currency: 'JPY', linkedAccountIds: [], ...overrides }
}

function firstMonth(data: FinanceData, options: Partial<ForecastOptions> = {}) {
  const forecast = computeForecast(data, { ...conservative, ...options })
  return { forecast, month: forecast.months[0]! }
}

describe('computeForecast — consolidated cash', () => {
  it('internal transfer of JPY 10,000 between owned accounts leaves the total unchanged except the fee', () => {
    const data = baseData({
      accounts: [account({ id: 'a' }), account({ id: 'b' })],
      balanceHistory: [snapshot('s', '2026-03-09', { a: 50000, b: 10000 })],
      scheduledEvents: [
        event({ id: 't', accountId: 'a', toAccountId: 'b', direction: 'transfer', amountMinor: 10000, feeMinor: 200, dueDate: '2026-03-20', status: 'planned' }),
      ],
    })
    const { forecast, month } = firstMonth(data)
    expect(month.openingMinor).toBe(60000)
    expect(month.inflowMinor).toBe(0)
    expect(month.outflowMinor).toBe(0)
    expect(month.feeMinor).toBe(200)
    expect(month.adjustmentMinor).toBe(0)
    expect(month.closingMinor).toBe(59800)
    // Both sides are counted per account, even in the conservative scenario.
    const byId = new Map(forecast.accounts.map((f) => [f.account.id, f.months[0]!.closingMinor]))
    expect(byId.get('a')).toBe(39800)
    expect(byId.get('b')).toBe(20000)
  })

  it('reports FX differences of a cross-currency internal transfer separately', () => {
    const data = baseData({
      accounts: [account({ id: 'cad', currency: 'CAD' }), account({ id: 'jpy' })],
      exchangeRates: { asOfDate: TODAY, ratesToBase: { JPY: 1, CAD: 100 } },
      balanceHistory: [snapshot('s', '2026-03-09', { cad: 50000, jpy: 0 })],
      scheduledEvents: [
        event({
          id: 't',
          accountId: 'cad',
          currency: 'CAD',
          toAccountId: 'jpy',
          toCurrency: 'JPY',
          toAmountMinor: 11000,
          direction: 'transfer',
          amountMinor: 10000,
          dueDate: '2026-03-20',
        }),
      ],
    })
    const { month } = firstMonth(data)
    expect(month.openingMinor).toBe(50000) // CAD 500.00 × 100
    expect(month.inflowMinor).toBe(0)
    expect(month.outflowMinor).toBe(0)
    expect(month.adjustmentMinor).toBe(1000) // received JPY 11,000 for CAD 100.00 (= JPY 10,000 at the fixed rate)
    expect(month.closingMinor).toBe(51000)
  })

  it('a transfer to an account excluded from assets is an external outflow', () => {
    const data = baseData({
      accounts: [account({ id: 'a' }), account({ id: 'family', includeInAssets: false })],
      balanceHistory: [snapshot('s', '2026-03-09', { a: 50000, family: 0 })],
      scheduledEvents: [event({ id: 't', accountId: 'a', toAccountId: 'family', direction: 'transfer', amountMinor: 5000, dueDate: '2026-03-20' })],
    })
    const { month } = firstMonth(data)
    expect(month.outflowMinor).toBe(5000)
    expect(month.closingMinor).toBe(45000)
  })

  it('debt payment of 9,000 principal + 1,000 interest: cash −10,000, debt −9,000, interest 1,000', () => {
    const data = baseData({
      accounts: [account({ id: 'a' })],
      balanceHistory: [snapshot('s', '2026-03-09', { a: 100000 })],
      debts: [debt({ id: 'd', outstandingPrincipalMinor: 100000 })],
      scheduledEvents: [event({ id: 'pay', accountId: 'a', amountMinor: 10000, interestMinor: 1000, debtId: 'd', dueDate: '2026-03-27' })],
    })
    const { month } = firstMonth(data)
    expect(month.outflowMinor).toBe(10000)
    expect(month.closingMinor).toBe(90000)
    expect(month.debtPrincipalMinor).toBe(9000)
    expect(month.interestMinor).toBe(1000)
    expect(month.interestEstimated).toBe(false)
    expect(month.debtOutstandingMinor).toBe(91000)
  })

  it('never counts a debt payment twice through the linked rule and a same-day event', () => {
    const data = baseData({
      accounts: [account({ id: 'a' })],
      balanceHistory: [snapshot('s', '2026-03-09', { a: 100000 })],
      recurringPayments: [rule({ id: 'loan', accountId: 'a', amountMinor: 10000, startDate: '2026-01-27' })],
      debts: [debt({ id: 'd', linkedPaymentRuleId: 'loan' })],
      scheduledEvents: [event({ id: 'pay', accountId: 'a', amountMinor: 10000, interestMinor: 500, debtId: 'd', dueDate: '2026-03-27' })],
    })
    const forecast = computeForecast(data, { ...conservative, months: 2 })
    const [march, april] = forecast.months
    expect(march!.outflowMinor).toBe(10000)
    expect(march!.debtPrincipalMinor).toBe(9500)
    expect(april!.outflowMinor).toBe(10000)
    expect(april!.debtPrincipalMinor).toBe(10000)
    expect(april!.debtOutstandingMinor).toBe(100000 - 9500 - 10000)
  })

  it('counts expected income only in the planned scenario', () => {
    const data = baseData({
      accounts: [account({ id: 'a' })],
      balanceHistory: [snapshot('s', '2026-03-09', { a: 10000 })],
      recurringPayments: [rule({ id: 'salary', direction: 'income', accountId: 'a', amountMinor: 200000, startDate: '2026-01-25' })],
    })
    const conservativeMonth = firstMonth(data)
    expect(conservativeMonth.month.inflowMinor).toBe(0)
    expect(conservativeMonth.forecast.excludedInflowCount).toBe(1)
    expect(conservativeMonth.forecast.excludedInflowMinor).toBe(200000)
    const planned = firstMonth(data, { scenario: 'forecast' })
    expect(planned.month.inflowMinor).toBe(200000)
    expect(planned.month.closingMinor).toBe(210000)
    expect(planned.month.estimatedCount).toBe(1)
  })

  it('recurring income marked as confirmed counts in the conservative scenario too', () => {
    const data = baseData({
      accounts: [account({ id: 'a' })],
      balanceHistory: [snapshot('s', '2026-03-09', { a: 10000 })],
      recurringPayments: [rule({ id: 'salary', direction: 'income', accountId: 'a', amountMinor: 200000, startDate: '2026-01-25', confirmedIncome: true })],
    })
    const { month, forecast } = firstMonth(data)
    expect(month.inflowMinor).toBe(200000)
    expect(month.closingMinor).toBe(210000)
    expect(month.estimatedCount).toBe(0)
    expect(forecast.excludedInflowCount).toBe(0)
  })

  it('unknown amounts are counted as unknown, never as zero-value certainty', () => {
    const data = baseData({
      accounts: [account({ id: 'a' })],
      balanceHistory: [snapshot('s', '2026-03-09', { a: 10000 })],
      scheduledEvents: [event({ id: 'x', accountId: 'a', amountMinor: null, dueDate: '2026-03-20', status: 'planned' })],
    })
    const { month } = firstMonth(data)
    expect(month.unknownCount).toBe(1)
    expect(month.closingMinor).toBe(10000)
  })

  it('confirmed card bill replaces the card subscription estimate (no double count)', () => {
    const data = baseData({
      accounts: [account({ id: 'a' })],
      balanceHistory: [snapshot('s', '2026-03-09', { a: 100000 })],
      cards: [card({ id: 'c', paymentAccountId: 'a', closingDay: 15, paymentDay: 10 })],
      recurringPayments: [rule({ id: 'sub', route: 'card', cardId: 'c', amountMinor: 1000, startDate: '2026-01-05' })],
      cardBills: [bill({ id: 'b', cardId: 'c', paymentAccountId: 'a', billingMonth: '2026-03', dueDate: '2026-04-10', amountMinor: 12000 })],
    })
    const forecast = computeForecast(data, { ...conservative, months: 2 })
    expect(forecast.months[1]!.outflowMinor).toBe(12000)
  })

  it('excludes accounts without a balance or an exchange rate, and says why', () => {
    const data = baseData({
      accounts: [account({ id: 'a' }), account({ id: 'new' }), account({ id: 'usd', currency: 'USD' })],
      balanceHistory: [snapshot('s', '2026-03-09', { a: 1000, usd: 500 })],
    })
    const { forecast, month } = firstMonth(data)
    expect(forecast.excluded.map((e) => [e.account.id, e.reason])).toEqual([
      ['new', 'noBalance'],
      ['usd', 'missingRate'],
    ])
    expect(month.openingMinor).toBe(1000)
  })

  it('chains months: next opening equals previous closing', () => {
    const data = baseData({
      accounts: [account({ id: 'a' })],
      balanceHistory: [snapshot('s', '2026-03-09', { a: 50000 })],
      recurringPayments: [rule({ id: 'rent', accountId: 'a', amountMinor: 20000, startDate: '2026-01-27' })],
    })
    const forecast = computeForecast(data, { ...conservative, months: 3 })
    expect(forecast.months.map((m) => m.month)).toEqual(['2026-03', '2026-04', '2026-05'])
    expect(forecast.months.map((m) => m.closingMinor)).toEqual([30000, 10000, -10000])
    expect(forecast.months[1]!.openingMinor).toBe(30000)
    expect(forecast.lowest).toEqual({ month: '2026-05', minor: -10000 })
    expect(forecast.accounts[0]!.shortageDate).toBe('2026-05-27')
  })

  it('clamps the horizon to 1–12 months', () => {
    expect(forecastMonthList(TODAY, 20)).toHaveLength(12)
    expect(forecastMonthList(TODAY, 0)).toHaveLength(1)
  })
})

describe('projectDebt', () => {
  it('estimates interest from the annual rate and flags it', () => {
    const data = baseData({
      accounts: [account({ id: 'a' })],
      recurringPayments: [rule({ id: 'loan', accountId: 'a', amountMinor: 10000, startDate: '2026-01-27' })],
      debts: [debt({ id: 'd', outstandingPrincipalMinor: 120000, annualInterestRate: 12, linkedPaymentRuleId: 'loan' })],
    })
    const projection = projectDebt(data, data.debts[0]!, { today: TODAY, months: ['2026-03'] })
    expect(projection.months[0]).toMatchObject({ interestMinor: 1200, principalMinor: 8800, outstandingMinor: 111200, interestEstimated: true })
    expect(projection.interestEstimated).toBe(true)
    expect(projection.payoffDate).not.toBeNull()
  })

  it('ignores payments on or before asOfDate and tracks the payoff date', () => {
    const data = baseData({
      accounts: [account({ id: 'a' })],
      recurringPayments: [rule({ id: 'loan', accountId: 'a', amountMinor: 10000, startDate: '2026-01-27' })],
      debts: [debt({ id: 'd', outstandingPrincipalMinor: 25000, asOfDate: '2026-02-27', linkedPaymentRuleId: 'loan' })],
    })
    const projection = projectDebt(data, data.debts[0]!, { today: TODAY, months: ['2026-03', '2026-04', '2026-05'] })
    expect(projection.months.map((m) => m.outstandingMinor)).toEqual([15000, 5000, 0])
    expect(projection.payoffDate).toBe('2026-05-27')
    expect(projection.payments.at(-1)?.overpaid).toBe(true)
  })

  it('reports what is left when a schedule with an end date stops before payoff', () => {
    const data = baseData({
      accounts: [account({ id: 'a' })],
      recurringPayments: [rule({ id: 'plan', accountId: 'a', amountMinor: 10000, startDate: '2026-01-27', endDate: '2026-04-27' })],
      debts: [debt({ id: 'd', outstandingPrincipalMinor: 50000, asOfDate: '2026-02-27', linkedPaymentRuleId: 'plan' })],
    })
    const projection = projectDebt(data, data.debts[0]!, { today: TODAY, months: ['2026-03'] })
    expect(projection.payoffDate).toBeNull()
    expect(projection.openEnded).toBe(false)
    expect(projection.remainingAfterScheduleMinor).toBe(30000)

    const openEnded = baseData({ ...data, recurringPayments: [rule({ id: 'plan', accountId: 'a', amountMinor: 10000, startDate: '2026-01-27' })] })
    expect(projectDebt(openEnded, openEnded.debts[0]!, { today: TODAY, months: ['2026-03'] }).openEnded).toBe(true)
  })
})

describe('goals and emergency fund', () => {
  const data = baseData({
    accounts: [account({ id: 'a' })],
    balanceHistory: [snapshot('s', '2026-03-09', { a: 40000 })],
    recurringPayments: [rule({ id: 'salary', direction: 'income', accountId: 'a', amountMinor: 50000, startDate: '2026-01-25' })],
  })

  it('computes progress, the monthly saving needed and the projection at the target month', () => {
    const target = goal({ id: 'g', linkedAccountIds: ['a'], targetDate: '2026-05-31' })
    const planned = computeForecast(data, { today: TODAY, months: 3, scenario: 'forecast' })
    const progress = goalProgress(data, target, TODAY, planned)
    expect(progress.currentMinor).toBe(40000)
    expect(progress.share).toBeCloseTo(0.4)
    expect(progress.monthsLeft).toBe(2)
    expect(progress.requiredPerMonthMinor).toBe(30000)
    expect(progress.projectedMinor).toBe(190000)
    expect(progress.status).toBe('onTrack')

    const strict = computeForecast(data, { today: TODAY, months: 3, scenario: 'conservative' })
    expect(goalProgress(data, target, TODAY, strict).status).toBe('behind')
  })

  it('does not earmark money for a goal without linked accounts', () => {
    const progress = goalProgress(data, goal({ id: 'g' }), TODAY)
    expect(progress.status).toBe('unlinked')
    expect(progress.currentMinor).toBeNull()
  })

  it('a goal without a target date has no deadline status and no monthly saving amount', () => {
    const progress = goalProgress(data, goal({ id: 'g', linkedAccountIds: ['a'], targetDate: undefined }), TODAY)
    expect(progress.status).toBe('noDeadline')
    expect(progress.requiredPerMonthMinor).toBeNull()
  })

  it('flags when projected cash falls below the emergency-fund threshold', () => {
    const spending = baseData({
      accounts: [account({ id: 'a' })],
      balanceHistory: [snapshot('s', '2026-03-09', { a: 80000 })],
      recurringPayments: [rule({ id: 'rent', accountId: 'a', amountMinor: 20000, startDate: '2026-01-27' })],
    })
    const forecast = computeForecast(spending, { today: TODAY, months: 3, scenario: 'conservative' })
    expect(emergencyFund(50000, forecast)).toMatchObject({ status: 'projectedBelow', firstBelow: { month: '2026-04', minor: 40000 } })
    expect(emergencyFund(undefined, forecast).status).toBe('notSet')
    expect(emergencyFund(90000, forecast).status).toBe('below')
  })
})
