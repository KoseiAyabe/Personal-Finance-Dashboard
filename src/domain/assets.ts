import type { CurrencyCode } from './currency'
import { diffDays, type ISODate } from './dates'
import { convertMinor, convertMinorExact, rateFor, roundHalfAwayFromZero, sumConverted, type RatesToBase } from './money'
import { latestObservations, type Observation } from './observations'
import type { Account, BalanceSnapshot, FinanceData } from './schema'

export interface AssetRow {
  account: Account
  observation: Observation | null
  nativeMinor: number | null
  /** Converted with the current FX rates; null when balance or rate is missing. */
  baseMinor: number | null
  rate: number | null
  stale: boolean
}

export interface CurrencyShare {
  currency: CurrencyCode
  nativeMinor: number
  baseMinor: number | null
  /** 0..1 of the known base total; null when the rate is missing. */
  share: number | null
}

export interface AssetSummary {
  baseCurrency: CurrencyCode
  /** Owned cash total; null whenever a balance or a rate is missing (never a silent zero). */
  totalBaseMinor: number | null
  /** Sum of the parts that could be valued. Shown only with an "incomplete" label. */
  knownBaseMinor: number
  complete: boolean
  rows: AssetRow[]
  /** Accounts tracked for payments but excluded from owned assets. */
  excludedRows: AssetRow[]
  byCurrency: CurrencyShare[]
  missingBalanceAccountIds: string[]
  missingRateCurrencies: CurrencyCode[]
  lastBalanceDate: ISODate | null
  oldestBalanceDate: ISODate | null
  rateDate: ISODate
  rateStale: boolean
  staleAccountIds: string[]
}

export const STALE_RATE_DAYS = 31

function buildRow(
  account: Account,
  observation: Observation | null,
  base: CurrencyCode,
  rates: RatesToBase,
  today: ISODate,
  staleDays: number,
): AssetRow {
  const rate = rateFor(account.currency, base, rates)
  const nativeMinor = observation?.amountMinor ?? null
  return {
    account,
    observation,
    nativeMinor,
    baseMinor: nativeMinor === null ? null : convertMinor(nativeMinor, account.currency, base, base, rates),
    rate,
    stale: observation !== null && diffDays(observation.date, today) > staleDays,
  }
}

/** Current owned cash assets, valued at the CURRENT exchange rates. */
export function computeAssetSummary(data: FinanceData, today: ISODate): AssetSummary {
  const base = data.settings.baseCurrency
  const rates = data.exchangeRates.ratesToBase
  const latest = latestObservations(data.balanceHistory)
  const active = data.accounts.filter((account) => !account.archived)
  const staleDays = data.settings.staleBalanceDays
  const rows = active
    .filter((a) => a.includeInAssets)
    .map((a) => buildRow(a, latest.get(a.id) ?? null, base, rates, today, staleDays))
  const excludedRows = active
    .filter((a) => !a.includeInAssets)
    .map((a) => buildRow(a, latest.get(a.id) ?? null, base, rates, today, staleDays))

  const observed = rows.filter((row) => row.nativeMinor !== null)
  const sum = sumConverted(
    observed.map((row) => ({ minor: row.nativeMinor as number, currency: row.account.currency })),
    base,
    base,
    rates,
  )
  const missingBalanceAccountIds = rows.filter((row) => row.nativeMinor === null).map((row) => row.account.id)

  const nativeByCurrency = new Map<CurrencyCode, number>()
  for (const row of observed) {
    nativeByCurrency.set(row.account.currency, (nativeByCurrency.get(row.account.currency) ?? 0) + (row.nativeMinor ?? 0))
  }
  const byCurrency: CurrencyShare[] = [...nativeByCurrency.entries()]
    .map(([currency, nativeMinor]) => {
      const exact = convertMinorExact(nativeMinor, currency, base, base, rates)
      const baseMinor = exact === null ? null : roundHalfAwayFromZero(exact)
      return { currency, nativeMinor, baseMinor, share: null as number | null }
    })
    .toSorted((a, b) => (b.baseMinor ?? -Infinity) - (a.baseMinor ?? -Infinity))
  const positiveKnown = byCurrency.reduce((acc, c) => acc + Math.max(0, c.baseMinor ?? 0), 0)
  for (const entry of byCurrency) {
    entry.share = entry.baseMinor === null || positiveKnown === 0 ? null : Math.max(0, entry.baseMinor) / positiveKnown
  }

  const dates = observed.map((row) => row.observation?.date).filter((d): d is ISODate => Boolean(d)).toSorted()
  const complete = sum.totalMinor !== null && missingBalanceAccountIds.length === 0

  return {
    baseCurrency: base,
    totalBaseMinor: complete ? sum.totalMinor : null,
    knownBaseMinor: sum.knownMinor,
    complete,
    rows,
    excludedRows,
    byCurrency,
    missingBalanceAccountIds,
    missingRateCurrencies: sum.missingCurrencies,
    lastBalanceDate: dates.at(-1) ?? null,
    oldestBalanceDate: dates[0] ?? null,
    rateDate: data.exchangeRates.asOfDate,
    rateStale: diffDays(data.exchangeRates.asOfDate, today) > STALE_RATE_DAYS,
    staleAccountIds: rows.filter((row) => row.stale).map((row) => row.account.id),
  }
}

export interface HistoryPoint {
  date: ISODate
  snapshotId: string
  /** Total in the current base currency; null if the snapshot lacks a needed rate. */
  totalMinor: number | null
  /** True when the snapshot used another base currency and was converted with its own cross rate. */
  converted: boolean
  missingCurrencies: CurrencyCode[]
}

export interface HistorySeries {
  baseCurrency: CurrencyCode
  points: HistoryPoint[]
  /** Snapshots in another base currency that could not be converted (never mixed silently). */
  excluded: { date: ISODate; snapshotId: string; baseCurrency: CurrencyCode }[]
}

/** Total of one snapshot in its OWN base currency, using its OWN stored rates. */
export function snapshotTotal(
  snapshot: BalanceSnapshot,
  accounts: Map<string, Account>,
): { totalMinor: number | null; knownMinor: number; missingCurrencies: CurrencyCode[] } {
  const amounts = snapshot.balances.flatMap((entry) => {
    const account = accounts.get(entry.accountId)
    return account && account.includeInAssets ? [{ minor: entry.amountMinor, currency: account.currency }] : []
  })
  return sumConverted(amounts, snapshot.baseCurrency, snapshot.baseCurrency, snapshot.ratesToBase)
}

/**
 * Historical owned-cash trend from COMPLETE snapshots only. Each point uses the rates stored
 * in that snapshot, so later FX changes never rewrite history. Snapshots in a different base
 * currency are converted only when the snapshot itself carries a rate for the current base.
 */
export function computeHistory(data: FinanceData): HistorySeries {
  const base = data.settings.baseCurrency
  const accounts = new Map(data.accounts.map((a) => [a.id, a]))
  const latestPerDate = new Map<ISODate, BalanceSnapshot>()
  for (const snapshot of data.balanceHistory) {
    if (snapshot.kind !== 'complete') continue
    const current = latestPerDate.get(snapshot.asOfDate)
    if (!current || snapshot.recordedAt > current.recordedAt) latestPerDate.set(snapshot.asOfDate, snapshot)
  }
  const points: HistoryPoint[] = []
  const excluded: HistorySeries['excluded'] = []
  for (const snapshot of [...latestPerDate.values()].toSorted((a, b) => a.asOfDate.localeCompare(b.asOfDate))) {
    const total = snapshotTotal(snapshot, accounts)
    if (snapshot.baseCurrency === base) {
      points.push({
        date: snapshot.asOfDate,
        snapshotId: snapshot.id,
        totalMinor: total.totalMinor,
        converted: false,
        missingCurrencies: total.missingCurrencies,
      })
      continue
    }
    const crossRate = snapshot.ratesToBase[base]
    if (crossRate === undefined) {
      excluded.push({ date: snapshot.asOfDate, snapshotId: snapshot.id, baseCurrency: snapshot.baseCurrency })
      continue
    }
    const convertedTotal =
      total.totalMinor === null
        ? null
        : convertMinor(total.totalMinor, snapshot.baseCurrency, base, snapshot.baseCurrency, snapshot.ratesToBase)
    points.push({
      date: snapshot.asOfDate,
      snapshotId: snapshot.id,
      totalMinor: convertedTotal,
      converted: true,
      missingCurrencies: total.missingCurrencies,
    })
  }
  return { baseCurrency: base, points, excluded }
}
