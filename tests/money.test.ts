import { describe, expect, it } from 'vitest'
import {
  convertMinor,
  formatMinorPlain,
  formatMoney,
  parseMoneyInput,
  roundHalfAwayFromZero,
  sumConverted,
} from '../src/domain/money'

describe('parseMoneyInput', () => {
  it('parses integer and decimal amounts into minor units without floating point', () => {
    expect(parseMoneyInput('100,000', 'JPY')).toEqual({ ok: true, minor: 100000 })
    expect(parseMoneyInput('250.00', 'CAD')).toEqual({ ok: true, minor: 25000 })
    expect(parseMoneyInput('0.1', 'USD')).toEqual({ ok: true, minor: 10 })
    expect(parseMoneyInput('1234.56', 'NZD')).toEqual({ ok: true, minor: 123456 })
    expect(parseMoneyInput('¥ 12,345', 'JPY')).toEqual({ ok: true, minor: 12345 })
  })

  it('supports zero and negative balances (overdraft)', () => {
    expect(parseMoneyInput('0', 'JPY')).toEqual({ ok: true, minor: 0 })
    expect(parseMoneyInput('-5,000', 'JPY')).toEqual({ ok: true, minor: -5000 })
    expect(parseMoneyInput('-0', 'JPY')).toEqual({ ok: true, minor: 0 })
  })

  it('normalizes full-width digits typed with a Japanese IME', () => {
    expect(parseMoneyInput('１２，３４５', 'JPY')).toEqual({ ok: true, minor: 12345 })
    expect(parseMoneyInput('－１００', 'JPY')).toEqual({ ok: true, minor: -100 })
  })

  it('rejects more decimals than the currency allows', () => {
    expect(parseMoneyInput('100.5', 'JPY')).toEqual({ ok: false, error: 'precision' })
    expect(parseMoneyInput('1.234', 'USD')).toEqual({ ok: false, error: 'precision' })
    // trailing zeros are not extra precision
    expect(parseMoneyInput('100.00', 'JPY')).toEqual({ ok: true, minor: 100 })
  })

  it('rejects invalid, empty and unsafe values', () => {
    expect(parseMoneyInput('', 'JPY')).toEqual({ ok: false, error: 'empty' })
    expect(parseMoneyInput('abc', 'JPY')).toEqual({ ok: false, error: 'invalid' })
    expect(parseMoneyInput('1-2', 'JPY')).toEqual({ ok: false, error: 'invalid' })
    expect(parseMoneyInput('99999999999999999999', 'JPY')).toEqual({ ok: false, error: 'range' })
  })
})

describe('formatMinorPlain', () => {
  it('round-trips with parseMoneyInput', () => {
    expect(formatMinorPlain(123456, 'CAD')).toBe('1234.56')
    expect(formatMinorPlain(-5, 'USD')).toBe('-0.05')
    expect(formatMinorPlain(100000, 'JPY')).toBe('100000')
  })
})

describe('currency conversion', () => {
  it('JPY 100,000 + CAD 250.00 at 100 JPY/CAD totals JPY 125,000', () => {
    const result = sumConverted(
      [
        { minor: 100000, currency: 'JPY' },
        { minor: 25000, currency: 'CAD' },
      ],
      'JPY',
      'JPY',
      { CAD: 100 },
    )
    expect(result).toEqual({ totalMinor: 125000, knownMinor: 125000, missingCurrencies: [] })
  })

  it('flags a missing rate instead of treating it as zero', () => {
    const result = sumConverted(
      [
        { minor: 100000, currency: 'JPY' },
        { minor: 25000, currency: 'NZD' },
      ],
      'JPY',
      'JPY',
      { CAD: 100 },
    )
    expect(result.totalMinor).toBeNull()
    expect(result.knownMinor).toBe(100000)
    expect(result.missingCurrencies).toEqual(['NZD'])
  })

  it('rounds half away from zero, once per aggregate', () => {
    expect(roundHalfAwayFromZero(2.5)).toBe(3)
    expect(roundHalfAwayFromZero(-2.5)).toBe(-3)
    // 1.005 * 100 is 100.49999999999999 in binary floating point; the noise is removed first.
    expect(roundHalfAwayFromZero(1.005 * 100)).toBe(101)
    expect(roundHalfAwayFromZero(1.49)).toBe(1)
    // 0.01 USD at 150.5 = 1.505 JPY each. Rounding per item would give 2 + 2 = 4; once per aggregate gives 3.
    const result = sumConverted(
      [
        { minor: 1, currency: 'USD' },
        { minor: 1, currency: 'USD' },
      ],
      'JPY',
      'JPY',
      { USD: 150.5 },
    )
    expect(result.totalMinor).toBe(3)
    expect(convertMinor(1, 'USD', 'JPY', 'JPY', { USD: 150.5 })).toBe(2)
  })

  it('converts between two non-base currencies via the base', () => {
    // 10.00 CAD at 100 JPY/CAD = 1000 JPY = 6.67 USD at 150 JPY/USD
    expect(convertMinor(1000, 'CAD', 'USD', 'JPY', { CAD: 100, USD: 150 })).toBe(667)
  })

  it('handles exponent differences exactly', () => {
    expect(convertMinor(12345, 'JPY', 'USD', 'JPY', { USD: 100 })).toBe(12345)
    expect(convertMinor(1, 'CAD', 'JPY', 'JPY', { CAD: 100 })).toBe(1)
  })
})

describe('formatMoney', () => {
  it('formats with locale-aware grouping and currency precision', () => {
    expect(formatMoney(125000, 'JPY', 'ja-JP')).toBe('¥125,000')
    expect(formatMoney(25000, 'CAD', 'en-US')).toBe('CA$250.00')
    expect(formatMoney(-500, 'JPY', 'ja-JP')).toBe('\u2212¥500')
  })
})
