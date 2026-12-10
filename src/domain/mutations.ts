import type { ISODate } from './dates'
import { newId } from './ids'
import { occurrenceKey } from './recurrence'
import type {
  Account,
  BalanceSnapshot,
  Card,
  CardBill,
  Debt,
  ExchangeRates,
  FinanceData,
  Goal,
  RecurringPayment,
  ScheduledEvent,
  Settings,
} from './schema'

/** A user-facing rule violation raised by a mutation (message is shown as-is). */
export class DomainError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'DomainError'
  }
}

function upsert<T extends { id: string }>(list: T[], item: T): T[] {
  const index = list.findIndex((existing) => existing.id === item.id)
  if (index === -1) return [...list, item]
  const next = [...list]
  next[index] = item
  return next
}

function without<T extends { id: string }>(list: T[], id: string): T[] {
  return list.filter((item) => item.id !== id)
}

export interface AccountUsage {
  observations: number
  cards: number
  bills: number
  rules: number
  events: number
  goals: number
}

export function accountUsage(data: FinanceData, accountId: string): AccountUsage {
  return {
    observations: data.balanceHistory.filter((s) => s.balances.some((b) => b.accountId === accountId)).length,
    cards: data.cards.filter((c) => c.paymentAccountId === accountId).length,
    bills: data.cardBills.filter((b) => b.paymentAccountId === accountId).length,
    rules: data.recurringPayments.filter((r) => r.accountId === accountId || r.toAccountId === accountId).length,
    events: data.scheduledEvents.filter((e) => e.accountId === accountId || e.toAccountId === accountId).length,
    goals: data.goals.filter((g) => g.linkedAccountIds.includes(accountId)).length,
  }
}

/** Currency is locked once any monetary history or obligation references the account. */
export function canChangeAccountCurrency(data: FinanceData, accountId: string): boolean {
  const usage = accountUsage(data, accountId)
  return usage.observations + usage.cards + usage.bills + usage.rules + usage.events === 0
}

export function saveAccount(data: FinanceData, account: Account): FinanceData {
  const existing = data.accounts.find((a) => a.id === account.id)
  if (existing && existing.currency !== account.currency && !canChangeAccountCurrency(data, account.id)) {
    throw new DomainError('履歴や支払いがある口座の通貨は変更できません。新しい口座を作成してください。')
  }
  return { ...data, accounts: upsert(data.accounts, account) }
}

export function setAccountArchived(data: FinanceData, accountId: string, archived: boolean): FinanceData {
  return { ...data, accounts: data.accounts.map((a) => (a.id === accountId ? { ...a, archived } : a)) }
}

/** Deletion is only allowed for unused accounts; referenced accounts must be archived instead. */
export function deleteAccount(data: FinanceData, accountId: string): FinanceData {
  const usage = accountUsage(data, accountId)
  if (Object.values(usage).some((count) => count > 0)) {
    throw new DomainError('履歴や支払いで使われている口座は削除できません。アーカイブしてください。')
  }
  return { ...data, accounts: without(data.accounts, accountId) }
}

export function addSnapshot(data: FinanceData, snapshot: BalanceSnapshot): FinanceData {
  return { ...data, balanceHistory: [...data.balanceHistory, snapshot] }
}

/** Explicit correction of a historical observation (UI asks for confirmation first). */
export function correctSnapshot(data: FinanceData, snapshot: BalanceSnapshot, now: Date): FinanceData {
  if (!data.balanceHistory.some((s) => s.id === snapshot.id)) throw new DomainError('記録が見つかりません')
  return { ...data, balanceHistory: upsert(data.balanceHistory, { ...snapshot, correctedAt: now.toISOString() }) }
}

export function deleteSnapshot(data: FinanceData, snapshotId: string): FinanceData {
  return { ...data, balanceHistory: without(data.balanceHistory, snapshotId) }
}

export function saveCard(data: FinanceData, card: Card): FinanceData {
  const account = data.accounts.find((a) => a.id === card.paymentAccountId)
  if (!account) throw new DomainError('引き落とし口座を選択してください')
  if (account.currency !== card.currency) {
    throw new DomainError(`カードの通貨は引き落とし口座の通貨 (${account.currency}) と同じにしてください`)
  }
  return { ...data, cards: upsert(data.cards, card) }
}

export function setCardArchived(data: FinanceData, cardId: string, archived: boolean): FinanceData {
  return { ...data, cards: data.cards.map((c) => (c.id === cardId ? { ...c, archived } : c)) }
}

export function deleteCard(data: FinanceData, cardId: string): FinanceData {
  if (data.cardBills.some((b) => b.cardId === cardId) || data.recurringPayments.some((r) => r.cardId === cardId)) {
    throw new DomainError('請求や定期支出があるカードは削除できません。アーカイブしてください。')
  }
  return { ...data, cards: without(data.cards, cardId) }
}

/** Enforces one bill per card and billing month. */
export function saveBill(data: FinanceData, bill: CardBill): FinanceData {
  const duplicate = data.cardBills.find(
    (b) => b.id !== bill.id && b.cardId === bill.cardId && b.billingMonth === bill.billingMonth,
  )
  if (duplicate) throw new DomainError(`このカードの ${bill.billingMonth} 締めの請求は既に登録されています`)
  const account = data.accounts.find((a) => a.id === bill.paymentAccountId)
  if (!account) throw new DomainError('引き落とし口座が見つかりません')
  if (account.currency !== bill.currency) {
    throw new DomainError(`請求の通貨は引き落とし口座の通貨 (${account.currency}) と同じにしてください`)
  }
  if (bill.status === 'paid' && !bill.paidDate) throw new DomainError('支払日を入力してください')
  return { ...data, cardBills: upsert(data.cardBills, bill) }
}

/**
 * Marks a bill paid. Balances are observations, so this NEVER changes an account balance:
 * the UI asks the user to record a fresh balance instead.
 */
export function markBillPaid(data: FinanceData, billId: string, paidDate: ISODate): FinanceData {
  const bill = data.cardBills.find((b) => b.id === billId)
  if (!bill) throw new DomainError('請求が見つかりません')
  if (bill.amountMinor === null) throw new DomainError('金額が未確定の請求は支払済みにできません。先に金額を入力してください。')
  return { ...data, cardBills: upsert(data.cardBills, { ...bill, status: 'paid', paidDate }) }
}

export function deleteBill(data: FinanceData, billId: string): FinanceData {
  return { ...data, cardBills: without(data.cardBills, billId) }
}

export function saveRule(data: FinanceData, rule: RecurringPayment): FinanceData {
  const transfer = rule.direction === 'transfer'
  if (transfer && rule.route !== 'account') throw new DomainError('振替は口座からにしてください')
  if (rule.route === 'account') {
    const account = data.accounts.find((a) => a.id === rule.accountId)
    if (!account) throw new DomainError(transfer ? '振替元の口座を選択してください' : '引き落とし口座を選択してください')
    if (account.currency !== rule.currency) {
      throw new DomainError(`口座引き落としの通貨は口座の通貨 (${account.currency}) と同じにしてください`)
    }
  } else if (!data.cards.some((c) => c.id === rule.cardId)) {
    throw new DomainError('カードを選択してください')
  }
  if (transfer) {
    const destination = data.accounts.find((a) => a.id === rule.toAccountId)
    if (!destination) throw new DomainError('振替先の口座を選択してください')
    if (destination.id === rule.accountId) throw new DomainError('振替元と異なる口座を選択してください')
    if (destination.currency !== rule.currency) {
      throw new DomainError(`定期振替の振替先は、振替元と同じ通貨 (${rule.currency}) の口座にしてください`)
    }
  }
  // Overrides copy the rule's kind when they are made, so a kind change would leave them behind.
  const existing = data.recurringPayments.find((r) => r.id === rule.id)
  if (existing && existing.direction !== rule.direction && data.scheduledEvents.some((e) => e.sourceRuleId === rule.id)) {
    throw new DomainError('個別に変更した回があるため、種類は変更できません。変更した回を元に戻すか、新しく登録してください。')
  }
  const cleaned: RecurringPayment = {
    ...rule,
    accountId: rule.route === 'account' ? rule.accountId : undefined,
    cardId: rule.route === 'card' ? rule.cardId : undefined,
    toAccountId: transfer ? rule.toAccountId : undefined,
    feeMinor: transfer ? rule.feeMinor : undefined,
    confirmedIncome: rule.direction === 'income' ? rule.confirmedIncome : undefined,
  }
  return { ...data, recurringPayments: upsert(data.recurringPayments, cleaned) }
}

export function deleteRule(data: FinanceData, ruleId: string): FinanceData {
  if (data.scheduledEvents.some((e) => e.sourceRuleId === ruleId)) {
    throw new DomainError('個別に変更した回があるため削除できません。停止 (無効化) するか終了日を設定してください。')
  }
  return {
    ...data,
    recurringPayments: without(data.recurringPayments, ruleId),
    debts: data.debts.map((d) => (d.linkedPaymentRuleId === ruleId ? { ...d, linkedPaymentRuleId: undefined } : d)),
  }
}

export function saveEvent(data: FinanceData, event: ScheduledEvent): FinanceData {
  const account = data.accounts.find((a) => a.id === event.accountId)
  if (!account) throw new DomainError('口座を選択してください')
  if (account.currency !== event.currency) {
    throw new DomainError(`金額の通貨は口座の通貨 (${account.currency}) と同じにしてください`)
  }
  if (event.status === 'paid' && !event.paidDate) throw new DomainError('支払日 (入金日) を入力してください')
  return { ...data, scheduledEvents: upsert(data.scheduledEvents, event) }
}

export function deleteEvent(data: FinanceData, eventId: string): FinanceData {
  return { ...data, scheduledEvents: without(data.scheduledEvents, eventId) }
}

/**
 * Edit or cancel ONE occurrence of a recurring rule. The override is an explicit event keyed by
 * rule ID + originally scheduled date, so regeneration never duplicates or resurrects it.
 */
export function overrideOccurrence(
  data: FinanceData,
  rule: RecurringPayment,
  originalDate: ISODate,
  changes: Partial<Pick<ScheduledEvent, 'dueDate' | 'amountMinor' | 'status' | 'paidDate' | 'note'>>,
): FinanceData {
  const key = occurrenceKey(rule.id, originalDate)
  const existing = data.scheduledEvents.find((e) => e.occurrenceKey === key)
  const card = rule.cardId ? data.cards.find((c) => c.id === rule.cardId) : undefined
  const accountId = rule.route === 'account' ? rule.accountId : card?.paymentAccountId
  if (!accountId) throw new DomainError('引き落とし口座が見つかりません')
  const account = data.accounts.find((a) => a.id === accountId)
  // Events are stored in the funding account's currency. A foreign-currency card charge can
  // therefore only be skipped (cancelled), not re-priced, through an override.
  const currency = account?.currency ?? rule.currency
  const event: ScheduledEvent = {
    id: existing?.id ?? newId(),
    name: rule.name,
    direction: rule.direction,
    dueDate: originalDate,
    amountMinor: currency === rule.currency ? rule.amountMinor : null,
    currency,
    accountId,
    status: 'confirmed',
    sourceRuleId: rule.id,
    occurrenceKey: key,
    category: rule.category,
    ...(rule.direction === 'transfer' ? { toAccountId: rule.toAccountId, toCurrency: rule.currency, feeMinor: rule.feeMinor } : {}),
    ...existing,
    ...changes,
  }
  if (rule.route === 'card' && rule.currency !== event.currency && event.status !== 'cancelled') {
    throw new DomainError('外貨のカード利用は「この回をスキップ」のみ対応しています。金額の変更は請求で調整してください。')
  }
  return { ...data, scheduledEvents: upsert(data.scheduledEvents, event) }
}

/** Remove an occurrence override so the rule's generated occurrence applies again. */
export function restoreOccurrence(data: FinanceData, key: string): FinanceData {
  return { ...data, scheduledEvents: data.scheduledEvents.filter((e) => e.occurrenceKey !== key) }
}

export function updateSettings(data: FinanceData, settings: Settings): FinanceData {
  if (settings.criticalDays > settings.alertDays) throw new DomainError('「緊急」の日数は「注意」の日数以下にしてください')
  return { ...data, settings }
}

/**
 * Replace current FX rates. The base currency rate is always 1. Historical snapshots keep
 * their own stored rates and are not affected.
 */
export function updateExchangeRates(data: FinanceData, rates: ExchangeRates): FinanceData {
  const ratesToBase = { ...rates.ratesToBase, [data.settings.baseCurrency]: 1 }
  return { ...data, exchangeRates: { asOfDate: rates.asOfDate, ratesToBase } }
}

/**
 * Change the base currency. History keeps its own base currency; current rates are reset
 * (only the new base = 1 is known) so totals are flagged incomplete until re-entered.
 */
export function changeBaseCurrency(data: FinanceData, baseCurrency: Settings['baseCurrency'], today: ISODate): FinanceData {
  if (baseCurrency === data.settings.baseCurrency) return data
  return {
    ...data,
    settings: { ...data.settings, baseCurrency, emergencyFundMinor: undefined },
    exchangeRates: { asOfDate: today, ratesToBase: { [baseCurrency]: 1 } },
  }
}

export function saveDebt(data: FinanceData, debt: Debt): FinanceData {
  return { ...data, debts: upsert(data.debts, debt) }
}

export function deleteDebt(data: FinanceData, debtId: string): FinanceData {
  return {
    ...data,
    debts: without(data.debts, debtId),
    scheduledEvents: data.scheduledEvents.map((e) => (e.debtId === debtId ? { ...e, debtId: undefined } : e)),
  }
}

export function saveGoal(data: FinanceData, goal: Goal): FinanceData {
  return { ...data, goals: upsert(data.goals, goal) }
}

export function deleteGoal(data: FinanceData, goalId: string): FinanceData {
  return { ...data, goals: without(data.goals, goalId) }
}
