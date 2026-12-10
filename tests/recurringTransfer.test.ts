import { describe, expect, it } from 'vitest'
import { computeForecast } from '../src/domain/forecast'
import { computeFunding } from '../src/domain/funding'
import { recurringItems } from '../src/domain/items'
import { DomainError, deleteAccount, overrideOccurrence, saveRule } from '../src/domain/mutations'
import type { FinanceData, RecurringPayment } from '../src/domain/schema'
import { validateFinanceData } from '../src/services/serialization'
import { TODAY, account, baseData, event, rule, snapshot } from './helpers'

const main = account({ id: 'a', name: 'Main' })
const other = account({ id: 'b', name: 'Other' })
const family = account({ id: 'f', name: 'Family', includeInAssets: false })

const topUp = rule({
  id: 'topup',
  direction: 'transfer',
  amountMinor: 12000,
  startDate: '2026-01-26',
  accountId: 'a',
  toAccountId: 'f',
})
const loan = rule({ id: 'loan', amountMinor: 12000, startDate: '2026-01-27', accountId: 'f' })

function familyData(rules: RecurringPayment[], overrides: Partial<FinanceData> = {}): FinanceData {
  return baseData({
    accounts: [main, family],
    balanceHistory: [snapshot('s', '2026-03-09', { a: 50000, f: 5000 })],
    recurringPayments: rules,
    ...overrides,
  })
}

function fundingFor(data: FinanceData, accountId: string) {
  const result = computeFunding(data, { today: TODAY, horizonDays: 30, mode: 'conservative' }).find((r) => r.account.id === accountId)
  if (!result) throw new Error('no result')
  return result
}

function validationDetails(data: FinanceData): string {
  const result = validateFinanceData(data)
  return result.ok ? '' : result.error.details.join('\n')
}

describe('recurring transfer — file format', () => {
  it('accepts a transfer between two accounts of one currency', () => {
    expect(validateFinanceData(familyData([topUp, loan])).ok).toBe(true)
  })

  it('needs a destination that differs from the source and is not reached by card', () => {
    expect(validationDetails(familyData([{ ...topUp, toAccountId: undefined }]))).toContain('振替先の口座が必要です')
    expect(validationDetails(familyData([{ ...topUp, toAccountId: 'a' }]))).toContain('振替元と振替先が同じです')
    expect(validationDetails(familyData([{ ...topUp, route: 'card', cardId: 'c' }]))).toContain('振替はカード経由にできません')
  })

  it('keeps transfer-only fields off expenses and income', () => {
    expect(validationDetails(familyData([{ ...loan, toAccountId: 'a' }]))).toContain('振替先は振替にだけ指定できます')
    expect(validationDetails(familyData([{ ...loan, feeMinor: 100 }]))).toContain('手数料は振替にだけ指定できます')
  })

  it('rejects a missing destination account or one in another currency', () => {
    expect(validationDetails(familyData([{ ...topUp, toAccountId: 'missing' }]))).toContain('存在しない振替先口座を参照しています')
    const usd = account({ id: 'u', currency: 'USD' })
    const data = familyData([{ ...topUp, toAccountId: 'u' }], { accounts: [main, family, usd] })
    expect(validationDetails(data)).toContain('振替元と同じ通貨 (JPY) の口座にしてください')
  })
})

describe('recurring transfer — schedule and funding', () => {
  it('generates confirmed transfer occurrences that carry the destination and fee', () => {
    const items = recurringItems(familyData([{ ...topUp, feeMinor: 110 }]), '2026-03-01', '2026-04-30')
    expect(items.map((item) => item.date)).toEqual(['2026-03-26', '2026-04-26'])
    expect(items[0]).toMatchObject({
      direction: 'transfer',
      accountId: 'a',
      toAccountId: 'f',
      toCurrency: 'JPY',
      feeMinor: 110,
      certainty: 'confirmed',
      isCardCharge: false,
    })
  })

  it('the top-up funds the repayment account even in the conservative view', () => {
    const without = fundingFor(familyData([loan]), 'f')
    expect(without.shortageDate).toBe('2026-03-27')
    expect(without.fundingNeededMinor).toBe(7000)

    const data = familyData([topUp, loan])
    const destination = fundingFor(data, 'f')
    expect(destination.days.map((d) => [d.date, d.balanceMinor])).toEqual([
      ['2026-03-26', 17000],
      ['2026-03-27', 5000],
    ])
    expect(destination.excludedInflows).toEqual([])
    expect(destination.severity).toBe('funded')

    const source = fundingFor(data, 'a')
    expect(source.days.map((d) => [d.date, d.balanceMinor])).toEqual([['2026-03-26', 38000]])
  })

  it('deducts the fee from the source only', () => {
    const data = familyData([{ ...topUp, feeMinor: 110 }, loan])
    expect(fundingFor(data, 'a').days.map((d) => d.balanceMinor)).toEqual([37890])
    expect(fundingFor(data, 'f').days.map((d) => d.balanceMinor)).toEqual([17000, 5000])
  })

  it('a skipped occurrence moves nothing on either side', () => {
    const skipped = overrideOccurrence(familyData([topUp]), topUp, '2026-03-26', { status: 'cancelled' })
    expect(fundingFor(skipped, 'a').days).toEqual([])
    expect(fundingFor(skipped, 'f').days).toEqual([])
  })
})

describe('recurring transfer — monthly forecast', () => {
  it('between owned accounts it is neither income nor expense; only the fee lowers the total', () => {
    const data = baseData({
      accounts: [main, other],
      balanceHistory: [snapshot('s', '2026-03-09', { a: 50000, b: 10000 })],
      recurringPayments: [rule({ id: 't', direction: 'transfer', amountMinor: 10000, feeMinor: 200, startDate: '2026-03-20', accountId: 'a', toAccountId: 'b' })],
    })
    const forecast = computeForecast(data, { today: TODAY, months: 1, scenario: 'conservative' })
    const month = forecast.months[0]!
    expect([month.inflowMinor, month.outflowMinor, month.feeMinor, month.closingMinor]).toEqual([0, 0, 200, 59800])
    const byId = new Map(forecast.accounts.map((f) => [f.account.id, f.months[0]!.closingMinor]))
    expect(byId.get('a')).toBe(39800)
    expect(byId.get('b')).toBe(20000)
  })

  it('to an account outside your assets it is an outflow', () => {
    const forecast = computeForecast(familyData([topUp]), { today: TODAY, months: 1, scenario: 'conservative' })
    const month = forecast.months[0]!
    expect([month.openingMinor, month.outflowMinor, month.closingMinor]).toEqual([50000, 12000, 38000])
  })
})

describe('recurring transfer — editing', () => {
  it('saveRule checks the destination', () => {
    const usd = account({ id: 'u', currency: 'USD' })
    const data = familyData([], { accounts: [main, family, usd] })
    expect(() => saveRule(data, { ...topUp, toAccountId: 'u' })).toThrow(DomainError)
    expect(() => saveRule(data, { ...topUp, toAccountId: 'a' })).toThrow('振替元と異なる口座を選択してください')
    expect(() => saveRule(data, { ...topUp, toAccountId: undefined })).toThrow('振替先の口座を選択してください')
  })

  it('saveRule drops fields that do not belong to the kind', () => {
    const saved = saveRule(familyData([]), { ...loan, toAccountId: 'a', feeMinor: 100, confirmedIncome: true })
    const stored = saved.recurringPayments[0]!
    expect([stored.toAccountId, stored.feeMinor, stored.confirmedIncome]).toEqual([undefined, undefined, undefined])
  })

  it('an edited occurrence stays a transfer to the same destination', () => {
    const data = overrideOccurrence(familyData([{ ...topUp, feeMinor: 110 }]), { ...topUp, feeMinor: 110 }, '2026-03-26', { amountMinor: 15000 })
    expect(data.scheduledEvents[0]).toMatchObject({
      direction: 'transfer',
      accountId: 'a',
      toAccountId: 'f',
      toCurrency: 'JPY',
      feeMinor: 110,
      amountMinor: 15000,
      status: 'confirmed',
    })
    expect(validateFinanceData(data).ok).toBe(true)
    expect(fundingFor(data, 'f').days.map((d) => d.balanceMinor)).toEqual([20000])
  })

  it('refuses to change the kind while an occurrence is overridden', () => {
    const data = familyData([topUp], {
      scheduledEvents: [
        event({ id: 'o', accountId: 'a', direction: 'transfer', toAccountId: 'f', sourceRuleId: 'topup', occurrenceKey: 'topup:2026-03-26', dueDate: '2026-03-26' }),
      ],
    })
    expect(() => saveRule(data, { ...topUp, direction: 'expense', toAccountId: undefined })).toThrow('種類は変更できません')
    expect(() => saveRule(data, { ...topUp, amountMinor: 15000 })).not.toThrow()
  })

  it('an account used only as a destination cannot be deleted', () => {
    const onlyMainObserved = { balanceHistory: [snapshot('s', '2026-03-09', { a: 50000 })] }
    expect(() => deleteAccount(familyData([], onlyMainObserved), 'f')).not.toThrow()
    expect(() => deleteAccount(familyData([topUp], onlyMainObserved), 'f')).toThrow(DomainError)
  })
})
