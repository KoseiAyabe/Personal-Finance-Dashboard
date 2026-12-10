import type { CurrencyCode } from './currency'
import { addDays, addMonths, lastDayOfMonth, monthOf, type ISODate, type ISOMonth } from './dates'
import { overriddenOccurrenceKeys } from './items'
import { roundHalfAwayFromZero } from './money'
import { occurrenceKey, occurrencesBetween } from './recurrence'
import type { Debt, FinanceData, Frequency, RecurringPayment } from './schema'

/** How far ahead a payoff date is searched for. */
const PAYOFF_SEARCH_YEARS = 50

const PERIODS_PER_YEAR: Record<Frequency, number> = { weekly: 52, monthly: 12, yearly: 1 }

export interface DebtPayment {
  key: string
  date: ISODate
  name: string
  source: 'rule' | 'event'
  /** Total cash paid; null when the amount is unknown. */
  amountMinor: number | null
  principalMinor: number
  interestMinor: number
  /** True when the interest part is estimated from annualInterestRate (not lender-confirmed). */
  interestEstimated: boolean
  /** Paid more than the remaining principal (the debt was already paid off). */
  overpaid: boolean
}

export interface DebtMonth {
  month: ISOMonth
  principalMinor: number
  interestMinor: number
  interestEstimated: boolean
  outstandingMinor: number
}

export interface DebtProjection {
  debt: Debt
  currency: CurrencyCode
  rule: RecurringPayment | undefined
  /** Recorded principal minus the principal of payments after asOfDate up to today. */
  currentMinor: number
  payments: DebtPayment[]
  months: DebtMonth[]
  /** Date the projected principal reaches zero, or null if the scheduled payments never get there. */
  payoffDate: ISODate | null
  /** Payments are scheduled (linked rule or debt events after asOfDate). */
  hasSchedule: boolean
  /** The linked rule repeats with no end date, so the schedule only stops at the search limit. */
  openEnded: boolean
  /** Principal still owed after every scheduled payment (within the payoff search). */
  remainingAfterScheduleMinor: number
  unknownAmounts: boolean
  interestEstimated: boolean
  /** Linked payments in another currency were left out (their amounts cannot reduce this debt). */
  currencyMismatch: boolean
}

function linkedRule(data: FinanceData, debt: Debt): RecurringPayment | undefined {
  return debt.linkedPaymentRuleId ? data.recurringPayments.find((rule) => rule.id === debt.linkedPaymentRuleId) : undefined
}

interface RawPayment {
  key: string
  date: ISODate
  name: string
  source: 'rule' | 'event'
  amountMinor: number | null
  interestMinor?: number
}

/**
 * Scheduled and recorded repayments of a debt dated after its asOfDate (the recorded principal
 * already reflects earlier payments) through `to`, in date order:
 * - occurrences of the linked recurring rule (overridden/cancelled occurrences excluded), and
 * - non-cancelled events that reference the debt or override an occurrence of the linked rule.
 * Payments in another currency than the debt are left out and reported.
 * Each payment is counted once.
 */
function rawPayments(data: FinanceData, debt: Debt, to: ISODate): { payments: RawPayment[]; currencyMismatch: boolean } {
  const rule = linkedRule(data, debt)
  const from = addDays(debt.asOfDate, 1)
  const payments: RawPayment[] = []
  let currencyMismatch = false
  if (rule?.active && rule.currency !== debt.currency) currencyMismatch = true
  else if (rule?.active) {
    const overridden = overriddenOccurrenceKeys(data)
    for (const date of occurrencesBetween(rule, from, to)) {
      const key = occurrenceKey(rule.id, date)
      if (!overridden.has(key)) payments.push({ key: `rule:${key}`, date, name: rule.name, source: 'rule', amountMinor: rule.amountMinor })
    }
  }
  for (const event of data.scheduledEvents) {
    if (event.status === 'cancelled') continue
    if (event.debtId !== debt.id && !(rule && event.sourceRuleId === rule.id)) continue
    const date = event.status === 'paid' ? (event.paidDate ?? event.dueDate) : event.dueDate
    if (date < from || date > to) continue
    if (event.currency !== debt.currency) {
      currencyMismatch = true
      continue
    }
    payments.push({ key: `event:${event.id}`, date, name: event.name, source: 'event', amountMinor: event.amountMinor, interestMinor: event.interestMinor })
  }
  return { payments: payments.toSorted((a, b) => a.date.localeCompare(b.date) || a.key.localeCompare(b.key)), currencyMismatch }
}

/** Split payments into interest and principal, reducing the outstanding principal in date order. */
function amortize(debt: Debt, rule: RecurringPayment | undefined, raw: RawPayment[]): DebtPayment[] {
  const periods = PERIODS_PER_YEAR[rule?.frequency ?? 'monthly']
  let outstanding = debt.outstandingPrincipalMinor
  return raw.map((payment) => {
    const explicitInterest = payment.interestMinor
    const estimate =
      explicitInterest === undefined && debt.annualInterestRate
        ? roundHalfAwayFromZero((outstanding * debt.annualInterestRate) / 100 / periods)
        : 0
    const interestMinor = payment.amountMinor === null ? 0 : Math.min(explicitInterest ?? estimate, payment.amountMinor)
    const available = payment.amountMinor === null ? 0 : payment.amountMinor - interestMinor
    const principalMinor = Math.min(available, outstanding)
    outstanding -= principalMinor
    return {
      ...payment,
      principalMinor,
      interestMinor,
      interestEstimated: explicitInterest === undefined && estimate > 0,
      overpaid: available > principalMinor,
    }
  })
}

/**
 * Projection of one debt's principal. Principal repayment reduces the debt; interest is an expense.
 * The cash side of each payment is handled by the payment schedule (account debit or card bill),
 * so this never adds a second cash outflow. Interest is lender-confirmed only when entered on an
 * event; otherwise it is estimated from annualInterestRate and flagged.
 */
export function projectDebt(data: FinanceData, debt: Debt, options: { today: ISODate; months: ISOMonth[] }): DebtProjection {
  const rule = linkedRule(data, debt)
  const lastMonth = options.months.at(-1)
  const horizon = lastMonth ? lastDayOfMonth(lastMonth) : options.today
  const searchEnd = addMonths(debt.asOfDate, PAYOFF_SEARCH_YEARS * 12)
  const raw = rawPayments(data, debt, searchEnd > horizon ? searchEnd : horizon)
  const all = amortize(debt, rule, raw.payments)

  let outstanding = debt.outstandingPrincipalMinor
  let payoffDate: ISODate | null = outstanding === 0 ? debt.asOfDate : null
  let currentMinor = outstanding
  for (const payment of all) {
    outstanding -= payment.principalMinor
    if (payment.date <= options.today) currentMinor = outstanding
    if (outstanding === 0 && payoffDate === null) payoffDate = payment.date
  }

  const payments = all.filter((payment) => payment.date <= horizon)
  const months: DebtMonth[] = []
  let running = debt.outstandingPrincipalMinor
  const byMonth = new Map<ISOMonth, DebtPayment[]>()
  for (const payment of payments) byMonth.set(monthOf(payment.date), [...(byMonth.get(monthOf(payment.date)) ?? []), payment])
  const firstMonth = options.months[0]
  // Payments before the first forecast month (between asOfDate and then) reduce the opening principal.
  for (const payment of payments) if (firstMonth && monthOf(payment.date) < firstMonth) running -= payment.principalMinor
  for (const month of options.months) {
    const inMonth = byMonth.get(month) ?? []
    const principalMinor = inMonth.reduce((sum, p) => sum + p.principalMinor, 0)
    running -= principalMinor
    months.push({
      month,
      principalMinor,
      interestMinor: inMonth.reduce((sum, p) => sum + p.interestMinor, 0),
      interestEstimated: inMonth.some((p) => p.interestEstimated),
      outstandingMinor: running,
    })
  }

  return {
    debt,
    currency: debt.currency,
    rule,
    currentMinor,
    payments,
    months,
    payoffDate,
    hasSchedule: all.length > 0,
    openEnded: rule !== undefined && rule.active && rule.endDate === undefined && !raw.currencyMismatch,
    remainingAfterScheduleMinor: outstanding,
    unknownAmounts: all.some((p) => p.amountMinor === null),
    interestEstimated: all.some((p) => p.interestEstimated),
    currencyMismatch: raw.currencyMismatch,
  }
}

export function projectDebts(data: FinanceData, options: { today: ISODate; months: ISOMonth[] }): DebtProjection[] {
  return data.debts.map((debt) => projectDebt(data, debt, options))
}
