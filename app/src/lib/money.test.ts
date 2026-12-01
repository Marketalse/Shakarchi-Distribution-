import { describe, expect, it } from 'vitest'
import { formatUsd, formatUsdSummary, formatIqdRate, localToUsd, multiplyUsd, sumUsd, usdCents, rateInForce, usdToIqd, invoiceIqd, rateExpiryNotice, type FxVersion } from './money'

describe('USD arithmetic and parallel settlement previews', () => {
  it('keeps cents exact across quantities and aggregation', () => {
    expect(sumUsd(['0.10', '0.20'])).toBe('0.30')
    expect(multiplyUsd('6.40', 3)).toBe('19.20')
    expect(formatUsd('-1234.50')).toBe('-$1,234.50')
  })
  it('rounds once at USD settlement and respects rate direction', () => {
    expect(localToUsd('60000', '1500')).toBe('40.00')
    expect(localToUsd('16000', '1600')).toBe('10.00')
    expect(localToUsd('1', '200')).toBe('0.01')
  })
  it('rejects invalid precision and undefined rates', () => {
    expect(() => usdCents('0.001')).toThrow()
    expect(() => localToUsd('100', '0')).toThrow()
    expect(() => usdCents('NaN')).toThrow()
  })
})

it('rounds summaries only and preserves exact ledger cents and rate digits',()=>{
 expect(formatUsdSummary('1234.05')).toBe('$1,234.1')
 expect(formatUsdSummary('-1.05')).toBe('-$1.1')
 expect(formatUsd('0.04')).toBe('$0.04')
 expect(usdCents('1234.05')).toBe(123405n)
 expect(formatIqdRate('1700.25000000')).toBe('$1 = 1,700.25 IQD')
})

describe('IQD equivalent at the invoice date', () => {
  const v = (version: number, rate: string, from: string, until: string): FxVersion => ({ id: 'v' + version, version, exchange_rate_used: rate, rate_timestamp: from, valid_until: until })
  const rates = [v(1, '1300', '2026-11-01T00:00:00Z', '2026-11-10T00:00:00Z'), v(2, '1310.5', '2026-11-05T00:00:00Z', '2026-11-20T00:00:00Z')]

  it('uses the latest version in force and never a rate outside its window', () => {
    expect(rateInForce(rates, '2026-11-03T12:00:00Z')?.version).toBe(1)
    expect(rateInForce(rates, '2026-11-07T12:00:00Z')?.version).toBe(2)
    expect(rateInForce(rates, '2026-11-05T00:00:00Z')?.version).toBe(2)
    expect(rateInForce(rates, '2026-11-20T00:00:00Z')).toBeUndefined()
    expect(rateInForce(rates, '2026-10-31T23:59:59Z')).toBeUndefined()
    expect(rateInForce([], '2026-11-07T12:00:00Z')).toBeUndefined()
    expect(rateInForce(rates, 'not a date')).toBeUndefined()
  })

  it('converts to whole IQD, rounding half up, without floating point', () => {
    expect(usdToIqd('100.00', '1310')).toBe('131,000')
    expect(usdToIqd('0.05', '1310')).toBe('66')
    expect(usdToIqd('0.01', '1310')).toBe('13')
    expect(usdToIqd('1007.50', '1310.5')).toBe('1,320,329')
    expect(usdToIqd('0.00', '1310')).toBe('0')
    expect(() => usdToIqd('1.00', '0')).toThrow()
    expect(() => usdToIqd('-1.00', '1310')).toThrow()
  })

  it('shows no IQD figure when no rate was in force on the invoice date', () => {
    expect(invoiceIqd('100.00', '2026-11-07T12:00:00Z', rates)).toEqual({ iqd: '131,050', rate: '1310.5' })
    expect(invoiceIqd('100.00', '2026-11-25T12:00:00Z', rates)).toMatchObject({ latest: true })
    expect(invoiceIqd('100.00', '2026-11-25T12:00:00Z', [])).toBeUndefined()
  })
})

describe('rate expiry notice', () => {
  const v = (version: number, valid_until: string) => ({ id: 'r' + version, version, exchange_rate_used: '1500', rate_timestamp: '2026-11-01T00:00:00Z', valid_until })
  const now = new Date('2026-12-01T09:00:00Z')
  it('says nothing when the newest rate is valid or there are no rates', () => {
    expect(rateExpiryNotice([], now)).toBeUndefined()
    expect(rateExpiryNotice([v(1, '2026-11-10T00:00:00Z'), v(2, '2026-12-02T00:00:00Z')], now)).toBeUndefined()
  })
  it('judges by the newest version, not an older one', () => {
    expect(rateExpiryNotice([v(2, '2026-11-20T00:00:00Z'), v(1, '2026-12-30T00:00:00Z')], now)).toMatch(/expired on 20 Nov 2026/)
  })
  it('treats the exact expiry moment as expired', () => {
    expect(rateExpiryNotice([v(1, '2026-12-01T09:00:00Z')], now)).toMatch(/expired/)
  })
})
