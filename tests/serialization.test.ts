import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { createDemoData } from '../src/domain/demo'
import { parseFinanceJson, serializeFinanceData, validateFinanceData } from '../src/services/serialization'
import { TODAY, account, baseData, card } from './helpers'

describe('finance file validation', () => {
  it('rejects malformed JSON', () => {
    const result = parseFinanceJson('{ "schemaVersion": 1, ')
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error.code).toBe('invalidJson')
  })

  it('rejects unsupported schema versions with an actionable message', () => {
    const result = parseFinanceJson(JSON.stringify({ ...baseData(), schemaVersion: 2 }))
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.error.code).toBe('unsupportedVersion')
      expect(result.error.message).toContain('schemaVersion 2')
    }
  })

  it('rejects invalid values with field paths', () => {
    const data = baseData({ accounts: [{ ...account({ id: 'a' }), currency: 'XXX' as 'JPY' }] })
    const result = validateFinanceData(JSON.parse(JSON.stringify(data)))
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.error.code).toBe('schema')
      expect(result.error.details.join('\n')).toContain('accounts[0].currency')
    }
  })

  it('rejects non-integer or unsafe money amounts', () => {
    const data = baseData({
      accounts: [account({ id: 'a' })],
      balanceHistory: [
        {
          id: 's',
          asOfDate: '2026-03-01',
          recordedAt: '2026-03-01T00:00:00Z',
          baseCurrency: 'JPY',
          ratesToBase: {},
          balances: [{ accountId: 'a', amountMinor: 10.5 }],
          kind: 'complete',
        },
      ],
    })
    expect(validateFinanceData(JSON.parse(JSON.stringify(data))).ok).toBe(false)
  })

  it('rejects broken references', () => {
    const data = baseData({ accounts: [account({ id: 'a' })], cards: [card({ id: 'c', paymentAccountId: 'missing' })] })
    const result = validateFinanceData(JSON.parse(JSON.stringify(data)))
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.error.code).toBe('integrity')
      expect(result.error.details.join('\n')).toContain('missing')
    }
  })

  it('round-trips the demo data without changes', () => {
    const demo = createDemoData(TODAY)
    const result = parseFinanceJson(serializeFinanceData(demo))
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.data).toEqual(demo)
  })

  it('the published example fixture is valid', () => {
    const text = readFileSync(new URL('../examples/finance.example.json', import.meta.url), 'utf8')
    const result = parseFinanceJson(text)
    if (!result.ok) throw new Error(`${result.error.message}\n${result.error.details.join('\n')}`)
    expect(result.data.accounts.length).toBeGreaterThan(0)
  })
})
