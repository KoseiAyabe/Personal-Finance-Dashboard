import { diffMonths, monthOf, type ISODate, type ISOMonth } from './dates'
import type { Forecast } from './forecast'
import { convertMinorExact, roundHalfAwayFromZero } from './money'
import { latestObservations } from './observations'
import type { Account, FinanceData, Goal } from './schema'

export type GoalStatus = 'achieved' | 'onTrack' | 'behind' | 'noDeadline' | 'noProjection' | 'unlinked' | 'incomplete'

export interface GoalProgress {
  goal: Goal
  accounts: Account[]
  /** Latest balances of the linked accounts in the goal currency; null when incomplete. */
  currentMinor: number | null
  /** current / target, 0–1 (capped). */
  share: number | null
  remainingMinor: number | null
  /** Months from this month to the target month (0 = this month). */
  monthsLeft: number | null
  /** Saving needed per month to reach the target by the target month. */
  requiredPerMonthMinor: number | null
  /** Projected balance of the linked accounts at the end of the target month, if within the forecast. */
  projectedMinor: number | null
  status: GoalStatus
  /** Linked accounts without a balance, or currencies without an exchange rate. */
  missing: string[]
}

/**
 * Progress of a savings goal. Money is never earmarked automatically: only the balances of the
 * accounts explicitly linked to the goal count. Other currencies are converted at the current rates.
 */
export function goalProgress(data: FinanceData, goal: Goal, today: ISODate, forecast?: Forecast): GoalProgress {
  const base = data.settings.baseCurrency
  const rates = data.exchangeRates.ratesToBase
  const accounts = goal.linkedAccountIds.flatMap((id) => data.accounts.filter((a) => a.id === id))
  const latest = latestObservations(data.balanceHistory)
  const missing: string[] = []

  let exact = 0
  for (const account of accounts) {
    const observation = latest.get(account.id)
    if (!observation) {
      missing.push(`${account.name}: 残高未登録`)
      continue
    }
    const converted = convertMinorExact(observation.amountMinor, account.currency, goal.currency, base, rates)
    if (converted === null) missing.push(`${account.currency}: 為替レート未設定`)
    else exact += converted
  }
  const currentMinor = accounts.length === 0 || missing.length > 0 ? null : roundHalfAwayFromZero(exact)
  const remainingMinor = currentMinor === null ? null : Math.max(0, goal.targetMinor - currentMinor)
  const share = currentMinor === null ? null : goal.targetMinor === 0 ? 1 : Math.min(1, Math.max(0, currentMinor / goal.targetMinor))

  const targetMonth: ISOMonth | null = goal.targetDate ? monthOf(goal.targetDate) : null
  const monthsLeft = targetMonth ? Math.max(0, diffMonths(monthOf(today), targetMonth)) : null
  const requiredPerMonthMinor =
    remainingMinor === null || monthsLeft === null ? null : remainingMinor === 0 ? 0 : Math.ceil(remainingMinor / Math.max(1, monthsLeft))

  let projectedMinor: number | null = null
  if (forecast && targetMonth && accounts.length > 0 && missing.length === 0) {
    let total = 0
    let complete = true
    for (const account of accounts) {
      const month = forecast.accounts.find((f) => f.account.id === account.id)?.months.find((m) => m.month === targetMonth)
      const converted = month ? convertMinorExact(month.closingMinor, account.currency, goal.currency, base, rates) : null
      if (converted === null) complete = false
      else total += converted
    }
    if (complete) projectedMinor = roundHalfAwayFromZero(total)
  }

  let status: GoalStatus
  if (accounts.length === 0) status = 'unlinked'
  else if (currentMinor === null) status = 'incomplete'
  else if (currentMinor >= goal.targetMinor) status = 'achieved'
  else if (!targetMonth) status = 'noDeadline'
  else if (projectedMinor === null) status = 'noProjection'
  else status = projectedMinor >= goal.targetMinor ? 'onTrack' : 'behind'

  return { goal, accounts, currentMinor, share, remainingMinor, monthsLeft, requiredPerMonthMinor, projectedMinor, status, missing }
}

export type EmergencyFundStatus = 'notSet' | 'unknown' | 'ok' | 'projectedBelow' | 'below'

export interface EmergencyFund {
  thresholdMinor: number | null
  currentMinor: number | null
  /** First forecast month whose closing cash is below the threshold. */
  firstBelow: { month: ISOMonth; minor: number } | null
  status: EmergencyFundStatus
}

/** Compare owned cash now and at each projected month end with the emergency-fund threshold. */
export function emergencyFund(thresholdMinor: number | undefined, forecast: Forecast): EmergencyFund {
  const currentMinor = forecast.months[0]?.openingMinor ?? null
  if (thresholdMinor === undefined) return { thresholdMinor: null, currentMinor, firstBelow: null, status: 'notSet' }
  if (forecast.lowest === null || currentMinor === null) return { thresholdMinor, currentMinor, firstBelow: null, status: 'unknown' }
  const below = forecast.months.find((m) => m.closingMinor < thresholdMinor)
  const firstBelow = below ? { month: below.month, minor: below.closingMinor } : null
  const status: EmergencyFundStatus = currentMinor < thresholdMinor ? 'below' : firstBelow ? 'projectedBelow' : 'ok'
  return { thresholdMinor, currentMinor, firstBelow, status }
}
