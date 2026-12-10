import type { ISODate } from './dates'
import type { BalanceSnapshot, SnapshotKind } from './schema'

/** One observed balance of one account, taken from a snapshot. */
export interface Observation {
  accountId: string
  date: ISODate
  amountMinor: number
  snapshotId: string
  kind: SnapshotKind
  recordedAt: string
  note?: string
}

function compareObservationsDesc(a: Observation, b: Observation): number {
  return b.date.localeCompare(a.date) || b.recordedAt.localeCompare(a.recordedAt)
}

export function allObservations(snapshots: BalanceSnapshot[]): Observation[] {
  return snapshots.flatMap((snapshot) =>
    snapshot.balances.map((entry) => ({
      accountId: entry.accountId,
      date: snapshot.asOfDate,
      amountMinor: entry.amountMinor,
      snapshotId: snapshot.id,
      kind: snapshot.kind,
      recordedAt: snapshot.recordedAt,
      note: entry.note,
    })),
  )
}

/** Newest first (by as-of date, then recording time). */
export function observationsForAccount(snapshots: BalanceSnapshot[], accountId: string): Observation[] {
  return allObservations(snapshots)
    .filter((observation) => observation.accountId === accountId)
    .toSorted(compareObservationsDesc)
}

/**
 * The current balance of each account is derived from its most recent observation
 * (complete or partial). No second mutable "balance" field exists.
 */
export function latestObservations(snapshots: BalanceSnapshot[]): Map<string, Observation> {
  const latest = new Map<string, Observation>()
  for (const observation of allObservations(snapshots)) {
    const current = latest.get(observation.accountId)
    if (!current || compareObservationsDesc(observation, current) < 0) latest.set(observation.accountId, observation)
  }
  return latest
}
