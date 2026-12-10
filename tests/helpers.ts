import { createEmptyData } from '../src/domain/factory'
import type { Account, BalanceSnapshot, Card, CardBill, FinanceData, RecurringPayment, ScheduledEvent } from '../src/domain/schema'

/** Fixed injected "today" for all date-dependent tests. */
export const TODAY = '2026-03-10'

export function account(overrides: Partial<Account> & { id: string }): Account {
  return {
    name: overrides.id,
    type: 'bank',
    currency: 'JPY',
    archived: false,
    includeInAssets: true,
    ...overrides,
  }
}

export function snapshot(
  id: string,
  asOfDate: string,
  balances: Record<string, number>,
  overrides: Partial<BalanceSnapshot> = {},
): BalanceSnapshot {
  return {
    id,
    asOfDate,
    recordedAt: `${asOfDate}T09:00:00.000Z`,
    baseCurrency: 'JPY',
    ratesToBase: { JPY: 1 },
    balances: Object.entries(balances).map(([accountId, amountMinor]) => ({ accountId, amountMinor })),
    kind: 'complete',
    ...overrides,
  }
}

export function card(overrides: Partial<Card> & { id: string; paymentAccountId: string }): Card {
  return {
    name: overrides.id,
    currency: 'JPY',
    paymentDay: 10,
    paymentMonthOffset: 1,
    archived: false,
    ...overrides,
  }
}

export function bill(overrides: Partial<CardBill> & { id: string; cardId: string; paymentAccountId: string }): CardBill {
  return {
    billingMonth: '2026-02',
    dueDate: '2026-03-12',
    amountMinor: 10000,
    currency: 'JPY',
    status: 'confirmed',
    ...overrides,
  }
}

export function rule(overrides: Partial<RecurringPayment> & { id: string }): RecurringPayment {
  return {
    name: overrides.id,
    direction: 'expense',
    amountMinor: 1000,
    currency: 'JPY',
    frequency: 'monthly',
    startDate: '2026-01-01',
    route: 'account',
    category: 'other',
    active: true,
    ...overrides,
  }
}

export function event(overrides: Partial<ScheduledEvent> & { id: string; accountId: string }): ScheduledEvent {
  return {
    name: overrides.id,
    direction: 'expense',
    dueDate: '2026-03-15',
    amountMinor: 1000,
    currency: 'JPY',
    status: 'confirmed',
    ...overrides,
  }
}

export function baseData(overrides: Partial<FinanceData> = {}): FinanceData {
  return {
    ...createEmptyData({ baseCurrency: 'JPY', locale: 'ja-JP', today: TODAY }),
    ...overrides,
  }
}
