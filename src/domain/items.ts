import type { CurrencyCode } from './currency'
import type { ISODate, ISOMonth } from './dates'
import { occurrenceKey, occurrencesBetween, parseOccurrenceKey } from './recurrence'
import type { BillStatus, Card, CardBill, EventStatus, FinanceData, RecurringPayment, ScheduledEvent } from './schema'

export type ItemSource = 'bill' | 'estimatedBill' | 'recurring' | 'event'
export type ItemStatus = BillStatus | EventStatus | 'scheduled'
export type ItemDirection = 'income' | 'expense' | 'transfer'
/** How reliable the amount is: confirmed amount, an estimate, or unknown (null). */
export type Certainty = 'confirmed' | 'estimated' | 'unknown'

/**
 * Unified view of anything that is scheduled to move money: explicit card bills, explicit
 * scheduled events (one-time payments, income, transfers, occurrence overrides), generated
 * recurring occurrences and generated card-bill estimates.
 */
export interface PaymentItem {
  key: string
  source: ItemSource
  /** Due / scheduled date. */
  date: ISODate
  paidDate?: ISODate
  name: string
  direction: ItemDirection
  amountMinor: number | null
  currency: CurrencyCode
  /** Cash account debited (or credited for income / source for transfers). */
  accountId?: string
  cardId?: string
  toAccountId?: string
  toAmountMinor?: number | null
  toCurrency?: CurrencyCode
  feeMinor?: number
  status: ItemStatus
  certainty: Certainty
  /** Charge on a credit card: contributes to a card bill, never a direct bank debit. */
  isCardCharge: boolean
  ruleId?: string
  eventId?: string
  billId?: string
  occurrenceKey?: string
  /** Originally scheduled date of a (possibly moved) recurring occurrence. */
  originalDate?: ISODate
  billingMonth?: ISOMonth
  category?: string
  debtId?: string
  interestMinor?: number
  /** Number of card charges behind a generated estimate. */
  estimateChargeCount?: number
}

function certaintyOf(amountMinor: number | null, estimated: boolean): Certainty {
  if (amountMinor === null) return 'unknown'
  return estimated ? 'estimated' : 'confirmed'
}

export function billItem(bill: CardBill, card: Card | undefined): PaymentItem {
  return {
    key: `bill:${bill.id}`,
    source: 'bill',
    date: bill.dueDate,
    paidDate: bill.paidDate,
    name: card?.name ?? 'カード請求',
    direction: 'expense',
    amountMinor: bill.amountMinor,
    currency: bill.currency,
    accountId: bill.paymentAccountId,
    cardId: bill.cardId,
    status: bill.status,
    certainty: certaintyOf(bill.amountMinor, bill.status === 'estimated'),
    isCardCharge: false,
    billId: bill.id,
    billingMonth: bill.billingMonth,
  }
}

export function eventItem(event: ScheduledEvent, rules: Map<string, RecurringPayment>): PaymentItem {
  const rule = event.sourceRuleId ? rules.get(event.sourceRuleId) : undefined
  const isCardCharge = rule?.route === 'card'
  const parsedKey = event.occurrenceKey ? parseOccurrenceKey(event.occurrenceKey) : null
  return {
    key: `event:${event.id}`,
    source: 'event',
    date: event.dueDate,
    paidDate: event.paidDate,
    name: event.name,
    direction: event.direction,
    amountMinor: event.amountMinor,
    currency: event.currency,
    accountId: isCardCharge ? undefined : event.accountId,
    cardId: isCardCharge ? rule?.cardId : undefined,
    toAccountId: event.toAccountId,
    toAmountMinor: event.toAmountMinor,
    toCurrency: event.toCurrency,
    feeMinor: event.feeMinor,
    status: event.status,
    certainty: certaintyOf(event.amountMinor, event.status === 'planned'),
    isCardCharge,
    eventId: event.id,
    ruleId: event.sourceRuleId,
    occurrenceKey: event.occurrenceKey,
    originalDate: parsedKey?.date,
    category: event.category ?? rule?.category,
    debtId: event.debtId,
    interestMinor: event.interestMinor,
  }
}

function recurringItem(rule: RecurringPayment, date: ISODate): PaymentItem {
  const key = occurrenceKey(rule.id, date)
  const transfer = rule.direction === 'transfer'
  return {
    key: `rule:${key}`,
    source: 'recurring',
    date,
    name: rule.name,
    direction: rule.direction,
    amountMinor: rule.amountMinor,
    currency: rule.currency,
    accountId: rule.route === 'account' ? rule.accountId : undefined,
    cardId: rule.route === 'card' ? rule.cardId : undefined,
    // A recurring transfer moves the same amount between two accounts of one currency.
    toAccountId: transfer ? rule.toAccountId : undefined,
    toCurrency: transfer ? rule.currency : undefined,
    feeMinor: transfer ? rule.feeMinor : undefined,
    status: 'scheduled',
    // A fixed recurring expense has a known amount. Recurring income is only expected unless the
    // user marked it as confirmed income (e.g. a salary). A recurring transfer moves the user's own
    // money on a schedule they set: it is confirmed, so the destination is credited in the
    // conservative view while the source is always debited.
    certainty: rule.direction === 'income' && rule.confirmedIncome !== true ? 'estimated' : 'confirmed',
    isCardCharge: rule.route === 'card',
    ruleId: rule.id,
    occurrenceKey: key,
    originalDate: date,
    category: rule.category,
  }
}

/**
 * Occurrence keys replaced by an explicit event (edited, moved or cancelled occurrences).
 * A debt repayment entered as a separate event on the same date as an occurrence of the debt's
 * linked recurring rule also replaces that occurrence, so one payment is never counted twice.
 */
export function overriddenOccurrenceKeys(data: FinanceData): Set<string> {
  const keys = new Set<string>()
  const linkedRule = new Map(data.debts.flatMap((debt) => (debt.linkedPaymentRuleId ? [[debt.id, debt.linkedPaymentRuleId] as const] : [])))
  for (const event of data.scheduledEvents) {
    if (event.occurrenceKey) keys.add(event.occurrenceKey)
    const ruleId = event.debtId ? linkedRule.get(event.debtId) : undefined
    if (ruleId && !event.occurrenceKey && event.status !== 'cancelled') keys.add(occurrenceKey(ruleId, event.dueDate))
  }
  return keys
}

/** Generated occurrences of active rules in [from, to], excluding overridden ones. */
export function recurringItems(data: FinanceData, from: ISODate, to: ISODate): PaymentItem[] {
  const overridden = overriddenOccurrenceKeys(data)
  const items: PaymentItem[] = []
  for (const rule of data.recurringPayments) {
    if (!rule.active) continue
    for (const date of occurrencesBetween(rule, from, to)) {
      if (overridden.has(occurrenceKey(rule.id, date))) continue
      items.push(recurringItem(rule, date))
    }
  }
  return items
}

export function ruleMap(data: FinanceData): Map<string, RecurringPayment> {
  return new Map(data.recurringPayments.map((rule) => [rule.id, rule]))
}

/** All explicit bills and events, regardless of date. */
export function explicitItems(data: FinanceData): PaymentItem[] {
  const cards = new Map(data.cards.map((card) => [card.id, card]))
  const rules = ruleMap(data)
  return [
    ...data.cardBills.map((bill) => billItem(bill, cards.get(bill.cardId))),
    ...data.scheduledEvents.map((event) => eventItem(event, rules)),
  ]
}

/** Card charges (generated or overridden) dated within [from, to], excluding cancelled ones. */
export function cardChargesBetween(data: FinanceData, from: ISODate, to: ISODate): PaymentItem[] {
  const rules = ruleMap(data)
  const overrides = data.scheduledEvents
    .map((event) => eventItem(event, rules))
    .filter((item) => item.isCardCharge && item.status !== 'cancelled' && item.date >= from && item.date <= to)
  return [...recurringItems(data, from, to).filter((item) => item.isCardCharge), ...overrides]
}

export function isOutstanding(item: PaymentItem): boolean {
  return item.status !== 'paid' && item.status !== 'cancelled'
}
