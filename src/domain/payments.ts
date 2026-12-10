import { estimatedCardBills } from './billing'
import type { ISODate } from './dates'
import { explicitItems, recurringItems, type ItemStatus, type PaymentItem } from './items'
import type { FinanceData } from './schema'

const SOURCE_ORDER: Record<PaymentItem['source'], number> = { bill: 0, estimatedBill: 1, event: 2, recurring: 3 }

export function sortItems(items: PaymentItem[]): PaymentItem[] {
  return items.toSorted(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      SOURCE_ORDER[a.source] - SOURCE_ORDER[b.source] ||
      a.name.localeCompare(b.name) ||
      a.key.localeCompare(b.key),
  )
}

/** Everything scheduled in [from, to]: bills, events, recurring occurrences and bill estimates. */
export function listPaymentItems(data: FinanceData, from: ISODate, to: ISODate): PaymentItem[] {
  const explicit = explicitItems(data).filter((item) => item.date >= from && item.date <= to)
  return sortItems([...explicit, ...recurringItems(data, from, to), ...estimatedCardBills(data, from, to)])
}

export interface PaymentFilter {
  accountId?: string
  cardId?: string
  statuses?: ItemStatus[]
  includeCardCharges?: boolean
  includeIncome?: boolean
}

export function filterItems(items: PaymentItem[], filter: PaymentFilter): PaymentItem[] {
  return items.filter((item) => {
    if (!filter.includeCardCharges && item.isCardCharge) return false
    if (filter.includeIncome === false && item.direction === 'income') return false
    if (filter.accountId && item.accountId !== filter.accountId && item.toAccountId !== filter.accountId) return false
    if (filter.cardId && item.cardId !== filter.cardId) return false
    if (filter.statuses && filter.statuses.length > 0 && !filter.statuses.includes(item.status)) return false
    return true
  })
}

/** Outflows from cash accounts (bills, account debits, transfers out) — what the bank will be asked to pay. */
export function isCashOutflow(item: PaymentItem): boolean {
  return !item.isCardCharge && (item.direction === 'expense' || item.direction === 'transfer')
}

/** Unpaid explicit outflows dated before `today` (overdue and unresolved). */
export function overdueItems(data: FinanceData, today: ISODate): PaymentItem[] {
  return sortItems(
    explicitItems(data).filter(
      (item) =>
        isCashOutflow(item) && item.date < today && item.status !== 'paid' && item.status !== 'cancelled',
    ),
  )
}
