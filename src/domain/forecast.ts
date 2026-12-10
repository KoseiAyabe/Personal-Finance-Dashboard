import { estimatedCardBills } from './billing'
import type { CurrencyCode } from './currency'
import { addMonthsToMonth, lastDayOfMonth, monthOf, type ISODate, type ISOMonth } from './dates'
import { projectDebts, type DebtProjection } from './debts'
import { collectAccountFlows, flowRole, isCountedInflow, type FundingFlow, type FundingMode } from './funding'
import { explicitItems, recurringItems } from './items'
import { convertMinorExact, rateFor, roundHalfAwayFromZero } from './money'
import { latestObservations, type Observation } from './observations'
import type { Account, FinanceData } from './schema'

/** conservative: confirmed income only. forecast: planned/expected income counted too. */
export type ForecastScenario = FundingMode

export const MIN_FORECAST_MONTHS = 1
export const MAX_FORECAST_MONTHS = 12

export interface AccountForecastMonth {
  month: ISOMonth
  openingMinor: number
  inflowMinor: number
  outflowMinor: number
  closingMinor: number
  /** Lowest end-of-day balance within the month. */
  lowestMinor: number
  unknownCount: number
}

export interface AccountForecast {
  account: Account
  /** Starting point. Null when the account has no balance record (then months is empty). */
  observation: Observation | null
  months: AccountForecastMonth[]
  /** Counted flows in date order (amounts in the account currency). */
  flows: FundingFlow[]
  /** Inflows not counted in this scenario. */
  excludedInflows: FundingFlow[]
  /** First date the projected balance goes below zero. */
  shortageDate: ISODate | null
  /** Counted in the consolidated view (owned, has a balance and an exchange rate). */
  consolidated: boolean
}

export interface ForecastMonth {
  month: ISOMonth
  openingMinor: number
  /** Income and money arriving from outside the owned accounts. */
  inflowMinor: number
  /** Expenses (including debt repayments and their interest) and money leaving the owned accounts. */
  outflowMinor: number
  /** Explicit transfer fees. */
  feeMinor: number
  /**
   * closing − (opening + inflow − outflow − fee): exchange-rate and rounding differences of
   * transfers between owned accounts. Zero for same-currency transfers.
   */
  adjustmentMinor: number
  closingMinor: number
  /** Items whose amount is unknown (not counted, never treated as zero). */
  unknownCount: number
  /** Counted items whose amount is an estimate. */
  estimatedCount: number
  /** Debt principal repaid / interest paid this month, in the base currency. */
  debtPrincipalMinor: number
  interestMinor: number
  interestEstimated: boolean
  /** Outstanding recorded debt at month end; null if a debt cannot be converted. */
  debtOutstandingMinor: number | null
}

export interface Forecast {
  scenario: ForecastScenario
  baseCurrency: CurrencyCode
  /** Fixed exchange-rate assumption used for every month. */
  rateDate: ISODate
  months: ForecastMonth[]
  accounts: AccountForecast[]
  debts: DebtProjection[]
  /** Owned accounts left out of the consolidated view, and why. */
  excluded: { account: Account; reason: 'noBalance' | 'missingRate' }[]
  /** Inflows not counted in this scenario (consolidated accounts only). */
  excludedInflowCount: number
  excludedInflowMinor: number
  /** Lowest month-end consolidated cash. */
  lowest: { month: ISOMonth; minor: number } | null
}

export interface ForecastOptions {
  today: ISODate
  months: number
  scenario: ForecastScenario
}

export function clampForecastMonths(months: number): number {
  return Math.min(MAX_FORECAST_MONTHS, Math.max(MIN_FORECAST_MONTHS, Math.round(months)))
}

export function forecastMonthList(today: ISODate, months: number): ISOMonth[] {
  const first = monthOf(today)
  return Array.from({ length: clampForecastMonths(months) }, (_, index) => addMonthsToMonth(first, index))
}

function isIncluded(account: Account): boolean {
  return account.includeInAssets && !account.archived
}

/** Per-account projection: start from the latest observation and bucket flows into months. */
function accountForecast(
  account: Account,
  observation: Observation | null,
  flows: FundingFlow[],
  excludedInflows: FundingFlow[],
  months: ISOMonth[],
): Omit<AccountForecast, 'consolidated'> {
  if (!observation || months.length === 0) {
    return { account, observation, months: [], flows, excludedInflows, shortageDate: null }
  }
  const first = months[0] as ISOMonth
  const sorted = flows.toSorted((a, b) => a.date.localeCompare(b.date))
  let balance = observation.amountMinor
  let shortageDate: ISODate | null = null
  let index = 0
  const result: AccountForecastMonth[] = months.map((month) => {
    const opening = balance
    let inflow = 0
    let outflow = 0
    let unknown = 0
    let lowest = balance
    // Flows dated before the first month (from an older observation, or overdue) fall into it.
    while (index < sorted.length) {
      const flow = sorted[index] as FundingFlow
      const bucket = monthOf(flow.date) < first ? first : monthOf(flow.date)
      if (bucket !== month) break
      index += 1
      if (flow.deltaMinor === null) unknown += 1
      else {
        if (flow.deltaMinor >= 0) inflow += flow.deltaMinor
        else outflow -= flow.deltaMinor
        balance += flow.deltaMinor
      }
      // Same-day flows are combined: only the end-of-day balance counts.
      const next = sorted[index]
      const endOfDay = !next || next.date !== flow.date
      if (endOfDay) {
        lowest = Math.min(lowest, balance)
        if (balance < 0 && shortageDate === null) shortageDate = flow.date
      }
    }
    return { month, openingMinor: opening, inflowMinor: inflow, outflowMinor: outflow, closingMinor: balance, lowestMinor: lowest, unknownCount: unknown }
  })
  return { account, observation, months: result, flows: sorted, excludedInflows, shortageDate }
}

interface Accumulator {
  opening: number
  inflow: number
  outflow: number
  fee: number
  closing: number
  unknown: number
  estimated: number
}

/**
 * Monthly cash-flow forecast.
 *
 * Per account (native currency) it starts from the latest balance observation and applies the same
 * cash flows as the funding alerts (card charges only through card bills; paid/unreconciled rules).
 * The consolidated view converts owned accounts at the current (fixed) exchange rates and rounds
 * once per figure. Transfers between consolidated accounts are neither income nor expense: only an
 * explicit fee changes the total, and FX/rounding differences are reported separately. Transfers
 * to or from other accounts (excluded from assets, or without a balance) are external flows.
 * Both sides of an internal transfer are always counted; the scenario only decides whether
 * planned/expected income is counted.
 */
export function computeForecast(data: FinanceData, options: ForecastOptions): Forecast {
  const { today, scenario } = options
  const base = data.settings.baseCurrency
  const rates = data.exchangeRates.ratesToBase
  const months = forecastMonthList(today, options.months)
  const horizon = lastDayOfMonth(months.at(-1) as ISOMonth)
  const latest = latestObservations(data.balanceHistory)

  const excluded: Forecast['excluded'] = []
  const consolidatedIds = new Set<string>()
  for (const account of data.accounts) {
    if (!isIncluded(account)) continue
    if (!latest.has(account.id)) excluded.push({ account, reason: 'noBalance' })
    else if (rateFor(account.currency, base, rates) === null) excluded.push({ account, reason: 'missingRate' })
    else consolidatedIds.add(account.id)
  }

  const earliest = [...latest.values()].reduce((min, o) => (o.date < min ? o.date : min), today)
  const generated = [...recurringItems(data, earliest, horizon), ...estimatedCardBills(data, earliest, horizon)]
  const explicit = explicitItems(data)

  const accounts: AccountForecast[] = data.accounts
    .filter((account) => !account.archived)
    .map((account) => {
      const observation = latest.get(account.id) ?? null
      const { flows, excludedInflows } = collectAccountFlows(account, observation, generated, explicit, {
        today,
        horizon,
        countInflow: (item) => {
          if (item.direction === 'transfer' && item.accountId && consolidatedIds.has(item.accountId) && consolidatedIds.has(account.id)) {
            return true
          }
          return isCountedInflow(item, scenario)
        },
      })
      return { ...accountForecast(account, observation, flows, excludedInflows, months), consolidated: consolidatedIds.has(account.id) }
    })

  // Consolidated: exact base-currency sums per month, rounded once per figure.
  const exact = (minor: number, currency: CurrencyCode) => convertMinorExact(minor, currency, base, base, rates) ?? 0
  const acc = new Map<ISOMonth, Accumulator>(months.map((m) => [m, { opening: 0, inflow: 0, outflow: 0, fee: 0, closing: 0, unknown: 0, estimated: 0 }]))
  let excludedInflowCount = 0
  let excludedInflowMinor = 0
  const first = months[0] as ISOMonth

  for (const forecast of accounts) {
    if (!forecast.consolidated) continue
    const { account } = forecast
    for (const month of forecast.months) {
      const a = acc.get(month.month) as Accumulator
      a.opening += exact(month.openingMinor, account.currency)
      a.closing += exact(month.closingMinor, account.currency)
    }
    for (const flow of forecast.excludedInflows) {
      excludedInflowCount += 1
      if (flow.deltaMinor !== null) excludedInflowMinor += exact(flow.deltaMinor, account.currency)
    }
  }

  for (const forecast of accounts) {
    if (!forecast.consolidated) continue
    const { account } = forecast
    for (const flow of forecast.flows) {
      const month = monthOf(flow.date) < first ? first : monthOf(flow.date)
      const a = acc.get(month)
      if (!a) continue
      if (flow.deltaMinor === null) {
        a.unknown += 1
        continue
      }
      if (flow.item.certainty === 'estimated') a.estimated += 1
      const { item } = flow
      const role = flowRole(item, account.id)
      if (item.direction === 'transfer') {
        const counterpart = role === 'out' ? item.toAccountId : item.accountId
        const internal = counterpart !== undefined && consolidatedIds.has(counterpart)
        const fee = role === 'out' ? (item.feeMinor ?? 0) : 0
        const principal = flow.deltaMinor + fee
        a.fee += exact(fee, account.currency)
        if (internal) continue // principal is neutral; any FX difference lands in the adjustment
        if (principal >= 0) a.inflow += exact(principal, account.currency)
        else a.outflow -= exact(principal, account.currency)
        continue
      }
      if (flow.deltaMinor >= 0) a.inflow += exact(flow.deltaMinor, account.currency)
      else a.outflow -= exact(flow.deltaMinor, account.currency)
    }
  }

  const debts = projectDebts(data, { today, months })
  const result: ForecastMonth[] = months.map((month, index) => {
    const a = acc.get(month) as Accumulator
    const opening = roundHalfAwayFromZero(a.opening)
    const inflow = roundHalfAwayFromZero(a.inflow)
    const outflow = roundHalfAwayFromZero(a.outflow)
    const fee = roundHalfAwayFromZero(a.fee)
    const closing = roundHalfAwayFromZero(a.closing)
    let principal = 0
    let interest = 0
    let outstanding: number | null = 0
    let interestEstimated = false
    for (const debt of debts) {
      const dm = debt.months[index]
      if (!dm) continue
      const p = convertMinorExact(dm.principalMinor, debt.currency, base, base, rates)
      const i = convertMinorExact(dm.interestMinor, debt.currency, base, base, rates)
      const o = convertMinorExact(dm.outstandingMinor, debt.currency, base, base, rates)
      principal += p ?? 0
      interest += i ?? 0
      outstanding = o === null || outstanding === null ? null : outstanding + o
      interestEstimated ||= dm.interestEstimated
    }
    return {
      month,
      openingMinor: opening,
      inflowMinor: inflow,
      outflowMinor: outflow,
      feeMinor: fee,
      adjustmentMinor: closing - (opening + inflow - outflow - fee),
      closingMinor: closing,
      unknownCount: a.unknown,
      estimatedCount: a.estimated,
      debtPrincipalMinor: roundHalfAwayFromZero(principal),
      interestMinor: roundHalfAwayFromZero(interest),
      interestEstimated,
      debtOutstandingMinor: data.debts.length === 0 ? null : outstanding === null ? null : roundHalfAwayFromZero(outstanding),
    }
  })

  const lowest = result.reduce<Forecast['lowest']>(
    (min, month) => (min === null || month.closingMinor < min.minor ? { month: month.month, minor: month.closingMinor } : min),
    null,
  )

  return {
    scenario,
    baseCurrency: base,
    rateDate: data.exchangeRates.asOfDate,
    months: result,
    accounts,
    debts,
    excluded,
    excludedInflowCount,
    excludedInflowMinor: roundHalfAwayFromZero(excludedInflowMinor),
    lowest: consolidatedIds.size === 0 ? null : lowest,
  }
}
