import { describe, expect, it } from 'vitest'
import { computeAssetSummary, computeHistory } from '../src/domain/assets'
import { updateExchangeRates } from '../src/domain/mutations'
import { TODAY, account, baseData, snapshot } from './helpers'

const jpy = account({ id: 'jpy' })
const cad = account({ id: 'cad', currency: 'CAD' })

describe('current asset summary', () => {
  it('values owned cash in the base currency with current rates', () => {
    const data = baseData({
      accounts: [jpy, cad],
      exchangeRates: { asOfDate: TODAY, ratesToBase: { JPY: 1, CAD: 100 } },
      balanceHistory: [snapshot('s', '2026-03-01', { jpy: 100000, cad: 25000 }, { ratesToBase: { JPY: 1, CAD: 100 } })],
    })
    const summary = computeAssetSummary(data, TODAY)
    expect(summary.totalBaseMinor).toBe(125000)
    expect(summary.complete).toBe(true)
    expect(summary.byCurrency.map((c) => [c.currency, c.baseMinor, c.share])).toEqual([
      ['JPY', 100000, 0.8],
      ['CAD', 25000, 0.2],
    ])
  })

  it('a missing FX rate or balance makes the total incomplete instead of zero', () => {
    const missingRate = baseData({
      accounts: [jpy, cad],
      balanceHistory: [snapshot('s', '2026-03-01', { jpy: 100000, cad: 25000 })],
    })
    const a = computeAssetSummary(missingRate, TODAY)
    expect(a.totalBaseMinor).toBeNull()
    expect(a.knownBaseMinor).toBe(100000)
    expect(a.missingRateCurrencies).toEqual(['CAD'])

    const missingBalance = baseData({
      accounts: [jpy, cad],
      exchangeRates: { asOfDate: TODAY, ratesToBase: { JPY: 1, CAD: 100 } },
      balanceHistory: [snapshot('s', '2026-03-01', { jpy: 100000 })],
    })
    const b = computeAssetSummary(missingBalance, TODAY)
    expect(b.totalBaseMinor).toBeNull()
    expect(b.missingBalanceAccountIds).toEqual(['cad'])
  })

  it('derives the current balance from the latest observation, including partial ones', () => {
    const data = baseData({
      accounts: [jpy],
      balanceHistory: [
        snapshot('s1', '2026-02-01', { jpy: 1000 }),
        snapshot('s2', '2026-03-05', { jpy: 3000 }, { kind: 'partial' }),
        snapshot('s3', '2026-03-01', { jpy: 2000 }),
      ],
    })
    expect(computeAssetSummary(data, TODAY).totalBaseMinor).toBe(3000)
  })

  it('excludes accounts that are not owned assets and archived accounts', () => {
    const data = baseData({
      accounts: [jpy, account({ id: 'family', includeInAssets: false }), account({ id: 'old', archived: true })],
      balanceHistory: [snapshot('s', '2026-03-01', { jpy: 1000, family: 5000, old: 9000 })],
    })
    const summary = computeAssetSummary(data, TODAY)
    expect(summary.totalBaseMinor).toBe(1000)
    expect(summary.excludedRows.map((r) => r.account.id)).toEqual(['family'])
  })
})

describe('historical trend', () => {
  it('uses each snapshot’s stored rates; later FX changes do not rewrite history', () => {
    const data = baseData({
      accounts: [jpy, cad],
      exchangeRates: { asOfDate: TODAY, ratesToBase: { JPY: 1, CAD: 100 } },
      balanceHistory: [snapshot('s', '2026-02-01', { jpy: 100000, cad: 25000 }, { ratesToBase: { JPY: 1, CAD: 100 } })],
    })
    const before = computeHistory(data).points
    const after = computeHistory(updateExchangeRates(data, { asOfDate: TODAY, ratesToBase: { CAD: 120 } })).points
    expect(before[0]?.totalMinor).toBe(125000)
    expect(after[0]?.totalMinor).toBe(125000)
  })

  it('uses complete snapshots only and marks points with missing rates as incomplete', () => {
    const data = baseData({
      accounts: [jpy, cad],
      balanceHistory: [
        snapshot('s1', '2026-01-01', { jpy: 1000, cad: 100 }, { ratesToBase: { JPY: 1, CAD: 100 } }),
        snapshot('s2', '2026-02-01', { jpy: 2000 }, { kind: 'partial' }),
        snapshot('s3', '2026-03-01', { jpy: 3000, cad: 100 }),
      ],
    })
    const points = computeHistory(data).points
    expect(points.map((p) => [p.date, p.totalMinor])).toEqual([
      ['2026-01-01', 1100],
      ['2026-03-01', null],
    ])
  })

  it('converts or excludes snapshots recorded in another base currency, never mixing silently', () => {
    const data = baseData({
      accounts: [jpy],
      balanceHistory: [
        snapshot('usd-base-with-cross', '2026-01-01', { jpy: 15000 }, { baseCurrency: 'USD', ratesToBase: { USD: 1, JPY: 0.01 } }),
        snapshot('usd-base-no-cross', '2026-02-01', { jpy: 15000 }, { baseCurrency: 'CAD', ratesToBase: { CAD: 1 } }),
      ],
    })
    const history = computeHistory(data)
    expect(history.points).toHaveLength(1)
    expect(history.points[0]).toMatchObject({ converted: true, totalMinor: 15000 })
    expect(history.excluded.map((e) => e.snapshotId)).toEqual(['usd-base-no-cross'])
  })
})
