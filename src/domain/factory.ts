import type { CurrencyCode } from './currency'
import type { ISODate } from './dates'
import type { RatesToBase } from './money'
import { SCHEMA_VERSION, type Account, type BalanceSnapshot, type FinanceData } from './schema'
import { newId } from './ids'

export function createEmptyData(options: { baseCurrency: CurrencyCode; locale: string; today: ISODate }): FinanceData {
  return {
    schemaVersion: SCHEMA_VERSION,
    settings: {
      baseCurrency: options.baseCurrency,
      locale: options.locale,
      alertDays: 7,
      criticalDays: 3,
      forecastMonths: 6,
      staleBalanceDays: 31,
    },
    exchangeRates: { asOfDate: options.today, ratesToBase: { [options.baseCurrency]: 1 } },
    accounts: [],
    balanceHistory: [],
    cards: [],
    cardBills: [],
    recurringPayments: [],
    scheduledEvents: [],
    debts: [],
    goals: [],
  }
}

/** Rates needed to value the given accounts, captured into a snapshot at recording time. */
export function ratesForAccounts(
  accounts: Account[],
  baseCurrency: CurrencyCode,
  currentRates: RatesToBase,
): RatesToBase {
  const rates: RatesToBase = { [baseCurrency]: 1 }
  for (const account of accounts) {
    const rate = currentRates[account.currency]
    if (account.currency !== baseCurrency && rate !== undefined) rates[account.currency] = rate
  }
  return rates
}

export function buildSnapshot(
  data: FinanceData,
  input: {
    asOfDate: ISODate
    balances: { accountId: string; amountMinor: number; note?: string }[]
    kind: BalanceSnapshot['kind']
    note?: string
    now: Date
    /** Rates as of the snapshot date; defaults to the current rates. */
    ratesToBase?: RatesToBase
  },
): BalanceSnapshot {
  const involved = data.accounts.filter((a) => input.balances.some((b) => b.accountId === a.id))
  return {
    id: newId(),
    asOfDate: input.asOfDate,
    recordedAt: input.now.toISOString(),
    baseCurrency: data.settings.baseCurrency,
    ratesToBase: ratesForAccounts(involved, data.settings.baseCurrency, input.ratesToBase ?? data.exchangeRates.ratesToBase),
    balances: input.balances.map((b) => ({
      accountId: b.accountId,
      amountMinor: b.amountMinor,
      ...(b.note ? { note: b.note } : {}),
    })),
    kind: input.kind,
    ...(input.note ? { note: input.note } : {}),
  }
}
