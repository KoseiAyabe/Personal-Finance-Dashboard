import { describe, expect, it } from 'vitest'
import { checkIntegrity } from '../src/domain/integrity'
import {
  DomainError,
  canChangeAccountCurrency,
  deleteAccount,
  markBillPaid,
  saveAccount,
  saveBill,
  saveCard,
} from '../src/domain/mutations'
import { account, baseData, bill, card, snapshot } from './helpers'

describe('mutations', () => {
  const data = baseData({
    accounts: [account({ id: 'a' })],
    cards: [card({ id: 'c', paymentAccountId: 'a' })],
    balanceHistory: [snapshot('s', '2026-03-01', { a: 50000 })],
    cardBills: [bill({ id: 'b', cardId: 'c', paymentAccountId: 'a', billingMonth: '2026-02' })],
  })

  it('enforces one bill per card and billing month', () => {
    expect(() =>
      saveBill(data, bill({ id: 'b2', cardId: 'c', paymentAccountId: 'a', billingMonth: '2026-02' })),
    ).toThrow(DomainError)
    expect(saveBill(data, bill({ id: 'b3', cardId: 'c', paymentAccountId: 'a', billingMonth: '2026-03' })).cardBills).toHaveLength(2)
  })

  it('requires bill currency to match the funding account currency', () => {
    expect(() =>
      saveBill(data, bill({ id: 'b4', cardId: 'c', paymentAccountId: 'a', billingMonth: '2026-04', currency: 'USD' })),
    ).toThrow(DomainError)
    expect(() => saveCard(data, card({ id: 'c2', paymentAccountId: 'a', currency: 'USD' }))).toThrow(DomainError)
  })

  it('marking a bill paid records the paid date and never mutates observed balances', () => {
    const next = markBillPaid(data, 'b', '2026-03-10')
    expect(next.cardBills[0]).toMatchObject({ status: 'paid', paidDate: '2026-03-10' })
    expect(next.balanceHistory).toBe(data.balanceHistory)
  })

  it('cannot mark a bill with unknown amount as paid', () => {
    const unknown = { ...data, cardBills: [{ ...data.cardBills[0]!, amountMinor: null }] }
    expect(() => markBillPaid(unknown, 'b', '2026-03-10')).toThrow(DomainError)
  })

  it('locks account currency once monetary history exists', () => {
    expect(canChangeAccountCurrency(data, 'a')).toBe(false)
    expect(() => saveAccount(data, { ...data.accounts[0]!, currency: 'USD' })).toThrow(DomainError)
    const fresh = baseData({ accounts: [account({ id: 'n' })] })
    expect(saveAccount(fresh, { ...fresh.accounts[0]!, currency: 'USD' }).accounts[0]?.currency).toBe('USD')
  })

  it('referenced accounts must be archived rather than deleted', () => {
    expect(() => deleteAccount(data, 'a')).toThrow(DomainError)
  })

  it('valid mutations keep referential integrity', () => {
    const next = saveBill(markBillPaid(data, 'b', '2026-03-10'), bill({ id: 'b5', cardId: 'c', paymentAccountId: 'a', billingMonth: '2026-05' }))
    expect(checkIntegrity(next)).toEqual([])
  })
})
