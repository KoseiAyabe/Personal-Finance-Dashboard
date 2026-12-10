import { estimatedCardBills, hasClosingMapping, unmappedCardCharges } from './billing'
import type { CurrencyCode } from './currency'
import { addDays, diffDays, maxDate, type ISODate } from './dates'
import { explicitItems, recurringItems, type PaymentItem } from './items'
import { latestObservations, type Observation } from './observations'
import type { Account, FinanceData } from './schema'

/**
 * conservative: excludes expected/unconfirmed income and unconfirmed incoming transfers.
 * forecast: also counts planned income and planned transfers (labelled separately in the UI).
 */
export type FundingMode = 'conservative' | 'forecast'
export type Severity = 'critical' | 'warning' | 'planned' | 'review' | 'funded'
export type ReviewReason =
  | 'overdue'
  | 'noBalance'
  | 'staleBalance'
  | 'unknownAmount'
  | 'needsReconciliation'
  | 'cardBillNeeded'
  | 'currencyMismatch'

export type FlowFlag =
  | 'overdue'
  | 'reconcile'
  | 'sameDay'
  | 'paidAfterObservation'
  | 'unknownAmount'
  | 'currencyMismatch'
  | 'estimated'

export interface FundingFlow {
  item: PaymentItem
  /** Signed change in the account's native minor units; null when unknown. */
  deltaMinor: number | null
  /** Date used in the projection (may differ from the due date for reconciliation items). */
  date: ISODate
  flags: FlowFlag[]
}

export interface FundingDay {
  date: ISODate
  flows: FundingFlow[]
  /** Net of the known amounts. Same-day flows are always combined. */
  netMinor: number
  /** Projected balance after this day, or null without a balance observation. */
  balanceMinor: number | null
  hasUnknown: boolean
}

export interface AccountFunding {
  account: Account
  currency: CurrencyCode
  observation: Observation | null
  days: FundingDay[]
  /** Inflows not counted in the current mode (shown for transparency). */
  excludedInflows: FundingFlow[]
  lowestBalanceMinor: number | null
  /** First date on which the projected balance goes below zero. */
  shortageDate: ISODate | null
  daysUntilShortage: number | null
  /** Minimum extra funding needed now to cover every known obligation through the horizon. */
  fundingNeededMinor: number
  outflowCount: number
  totalKnownOutflowMinor: number
  severity: Severity
  reasons: ReviewReason[]
  confidence: 'complete' | 'estimated' | 'incomplete'
}

export interface FundingOptions {
  today: ISODate
  horizonDays: number
  mode: FundingMode
}

export const SEVERITY_RANK: Record<Severity, number> = { critical: 0, warning: 1, planned: 2, review: 3, funded: 4 }

export type FlowRole = 'out' | 'in'
type Role = FlowRole

/** Whether an item debits ('out') or credits ('in') the account, or does not touch it. */
export function flowRole(item: PaymentItem, accountId: string): Role | null {
  if (item.isCardCharge) return null
  if (item.direction === 'expense' && item.accountId === accountId) return 'out'
  if (item.direction === 'income' && item.accountId === accountId) return 'in'
  if (item.direction === 'transfer') {
    if (item.accountId === accountId) return 'out'
    if (item.toAccountId === accountId) return 'in'
  }
  return null
}

/** Signed native amount of an item for one account, or null if unknown / not in the account's currency. */
function signedAmount(item: PaymentItem, role: Role, account: Account): { delta: number | null; mismatch: boolean } {
  if (role === 'out') {
    if (item.currency !== account.currency) return { delta: null, mismatch: true }
    if (item.amountMinor === null) return { delta: null, mismatch: false }
    return { delta: -(item.amountMinor + (item.direction === 'transfer' ? (item.feeMinor ?? 0) : 0)), mismatch: false }
  }
  if (item.direction === 'transfer') {
    const currency = item.toCurrency ?? item.currency
    if (currency !== account.currency) return { delta: null, mismatch: true }
    const amount = item.toAmountMinor ?? (currency === item.currency ? item.amountMinor : null)
    return { delta: amount ?? null, mismatch: false }
  }
  if (item.currency !== account.currency) return { delta: null, mismatch: true }
  return { delta: item.amountMinor, mismatch: false }
}

export function isCountedInflow(item: PaymentItem, mode: FundingMode): boolean {
  return mode === 'forecast' || item.certainty === 'confirmed'
}

export interface FlowCollectionOptions {
  today: ISODate
  /** Last date (inclusive) of the projection. */
  horizon: ISODate
  /** Inflows for which this returns false are returned separately as excludedInflows. */
  countInflow: (item: PaymentItem) => boolean
}

/**
 * Cash flows of ONE account, in its native currency, from its latest balance observation through
 * the horizon. Shared by funding alerts and the monthly forecast. Rules:
 * - Paid items on/before the observation date are assumed reflected and not deducted again.
 * - Paid items after the observation are deducted once until a new balance is recorded.
 * - Unpaid explicit items due on/before the observation date need reconciliation: they are
 *   conservatively deducted (on the observation date) and flagged — never assumed reflected.
 * - Generated recurring occurrences are counted from the observation date onward; ones dated
 *   exactly on the observation date are counted conservatively and flagged as ambiguous.
 * - Card charges are not bank debits; the bank only sees the card bill (explicit or estimated).
 */
export function collectAccountFlows(
  account: Account,
  observation: Observation | null,
  generated: PaymentItem[],
  explicit: PaymentItem[],
  options: FlowCollectionOptions,
): { flows: FundingFlow[]; excludedInflows: FundingFlow[] } {
  const { today, horizon, countInflow } = options
  const startDate = observation?.date ?? today
  const flows: FundingFlow[] = []
  const excludedInflows: FundingFlow[] = []

  const push = (item: PaymentItem, role: Role, date: ISODate, flags: FlowFlag[]) => {
    const { delta, mismatch } = signedAmount(item, role, account)
    if (mismatch) flags.push('currencyMismatch')
    else if (delta === null) flags.push('unknownAmount')
    if (role === 'out' && item.certainty === 'estimated') flags.push('estimated')
    const flow: FundingFlow = { item, deltaMinor: delta, date, flags }
    if (role === 'in' && !countInflow(item)) excludedInflows.push(flow)
    else flows.push(flow)
  }

  for (const item of explicit) {
    const role = flowRole(item, account.id)
    if (!role || item.status === 'cancelled') continue
    if (item.status === 'paid') {
      const effective = item.paidDate ?? item.date
      if (!observation || effective <= observation.date || effective > horizon) continue
      push(item, role, effective, ['paidAfterObservation'])
      continue
    }
    if (item.date > horizon) continue
    if (role === 'in') {
      if (item.date < startDate) continue
      push(item, role, item.date, [])
      continue
    }
    const flags: FlowFlag[] = []
    if (item.date < today) flags.push('overdue')
    if (observation && item.date <= observation.date) flags.push('reconcile')
    push(item, role, maxDate(item.date, startDate), flags)
  }

  for (const item of generated) {
    const role = flowRole(item, account.id)
    if (!role || item.date < startDate || item.date > horizon) continue
    const sameDay = observation !== null && item.date === observation.date
    if (role === 'in' && sameDay) continue
    push(item, role, item.date, sameDay ? ['sameDay'] : [])
  }

  return { flows, excludedInflows }
}

/** Cumulative funding projection for ONE account in its native currency (see collectAccountFlows). */
export function computeAccountFunding(
  data: FinanceData,
  account: Account,
  observation: Observation | null,
  generated: PaymentItem[],
  explicit: PaymentItem[],
  options: FundingOptions,
): AccountFunding {
  const { today, mode } = options
  const horizon = addDays(today, options.horizonDays)
  const startDate = observation?.date ?? today
  const { flows, excludedInflows } = collectAccountFlows(account, observation, generated, explicit, {
    today,
    horizon,
    countInflow: (item) => isCountedInflow(item, mode),
  })
  const reasons = new Set<ReviewReason>()

  // Cards without a closing day: charges cannot be mapped to a bill, so ask for the bill instead.
  const unmapped = unmappedCardCharges(data, today, horizon)
  for (const card of data.cards) {
    if (card.archived || card.paymentAccountId !== account.id || hasClosingMapping(card)) continue
    const hasCharges = unmapped.some((item) => item.cardId === card.id)
    const hasBill = data.cardBills.some(
      (bill) => bill.cardId === card.id && bill.status !== 'cancelled' && bill.dueDate >= today && bill.dueDate <= horizon,
    )
    if (hasCharges && !hasBill) reasons.add('cardBillNeeded')
  }

  const byDate = new Map<ISODate, FundingFlow[]>()
  for (const flow of flows) byDate.set(flow.date, [...(byDate.get(flow.date) ?? []), flow])

  let balance = observation?.amountMinor ?? null
  let lowest = balance
  let shortageDate: ISODate | null = balance !== null && balance < 0 && flows.length > 0 ? startDate : null
  const days: FundingDay[] = [...byDate.keys()].toSorted().map((date) => {
    const dayFlows = byDate.get(date) ?? []
    const netMinor = dayFlows.reduce((sum, flow) => sum + (flow.deltaMinor ?? 0), 0)
    if (balance !== null) {
      balance += netMinor
      if (lowest === null || balance < lowest) lowest = balance
      if (balance < 0 && shortageDate === null) shortageDate = date
    }
    return { date, flows: dayFlows, netMinor, balanceMinor: balance, hasUnknown: dayFlows.some((f) => f.deltaMinor === null) }
  })

  const outflows = flows.filter((flow) => flowRole(flow.item, account.id) === 'out')
  const allFlags = new Set(flows.flatMap((flow) => flow.flags))
  if (allFlags.has('overdue')) reasons.add('overdue')
  if (allFlags.has('reconcile') || allFlags.has('sameDay')) reasons.add('needsReconciliation')
  if (outflows.some((flow) => flow.flags.includes('unknownAmount'))) reasons.add('unknownAmount')
  if (allFlags.has('currencyMismatch')) reasons.add('currencyMismatch')
  if (outflows.length > 0 || reasons.has('cardBillNeeded')) {
    if (!observation) reasons.add('noBalance')
    else if (diffDays(observation.date, today) > data.settings.staleBalanceDays) reasons.add('staleBalance')
  }

  const daysUntilShortage = shortageDate === null ? null : diffDays(today, shortageDate)
  const { criticalDays, alertDays } = data.settings
  let severity: Severity
  if (reasons.has('overdue') || (daysUntilShortage !== null && daysUntilShortage <= criticalDays)) severity = 'critical'
  else if (daysUntilShortage !== null && daysUntilShortage <= alertDays) severity = 'warning'
  else if (daysUntilShortage !== null) severity = 'planned'
  else if (reasons.size > 0) severity = 'review'
  else severity = 'funded'

  const confidence = reasons.size > 0 ? 'incomplete' : allFlags.has('estimated') ? 'estimated' : 'complete'

  return {
    account,
    currency: account.currency,
    observation,
    days,
    excludedInflows,
    lowestBalanceMinor: lowest,
    shortageDate,
    daysUntilShortage,
    fundingNeededMinor: lowest !== null && lowest < 0 ? -lowest : 0,
    outflowCount: outflows.length,
    totalKnownOutflowMinor: -outflows.reduce((sum, flow) => sum + (flow.deltaMinor ?? 0), 0),
    severity,
    reasons: [...reasons],
    confidence,
  }
}

/** Funding projection for every account that has (or could have) obligations, most severe first. */
export function computeFunding(data: FinanceData, options: FundingOptions): AccountFunding[] {
  const latest = latestObservations(data.balanceHistory)
  const horizon = addDays(options.today, options.horizonDays)
  const starts = data.accounts.map((a) => latest.get(a.id)?.date ?? options.today)
  const earliest = starts.reduce((min, d) => (d < min ? d : min), options.today)
  const generated = [...recurringItems(data, earliest, horizon), ...estimatedCardBills(data, earliest, horizon)]
  const explicit = explicitItems(data)

  return data.accounts
    .map((account) => computeAccountFunding(data, account, latest.get(account.id) ?? null, generated, explicit, options))
    .filter((result) => !result.account.archived || result.outflowCount > 0)
    .toSorted(
      (a, b) =>
        SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] ||
        (a.shortageDate ?? '9999').localeCompare(b.shortageDate ?? '9999') ||
        a.account.name.localeCompare(b.account.name),
    )
}

/** Projected balance after the day of each item (by item key), for list/calendar warnings. */
export function projectedBalanceByItem(results: AccountFunding[]): Map<string, { balanceMinor: number | null; accountId: string }> {
  const map = new Map<string, { balanceMinor: number | null; accountId: string }>()
  for (const result of results) {
    for (const day of result.days) {
      for (const flow of day.flows) {
        map.set(`${flow.item.key}|${result.account.id}`, { balanceMinor: day.balanceMinor, accountId: result.account.id })
      }
    }
  }
  return map
}
