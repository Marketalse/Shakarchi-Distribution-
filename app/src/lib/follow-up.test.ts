import { describe, expect, it } from 'vitest'
import { afterNoSale, dueDate, instagramHandle, instagramLink, NEXT_VISIT_DAYS } from './follow-up'

describe('next-visit reminder rule', () => {
  const visit = { sale: false, noSaleVisits: 1, hasOpenReminder: false }
  it('creates one reminder after the first no-sale visit', () => expect(afterNoSale(visit)).toBe('create'))
  it('creates none and asks what to do after the second', () => expect(afterNoSale({ ...visit, noSaleVisits: 2 })).toBe('ask'))
  it('creates none after a sale', () => expect(afterNoSale({ ...visit, sale: true })).toBe('none'))
  it('never creates a second open reminder', () => expect(afterNoSale({ ...visit, hasOpenReminder: true })).toBe('none'))
  it('still asks on the second no-sale visit while the first reminder is open', () => expect(afterNoSale({ ...visit, noSaleVisits: 2, hasOpenReminder: true })).toBe('ask'))
  it('is due 3 days later by default, by Baghdad date', () => {
    expect(NEXT_VISIT_DAYS).toBe(3)
    expect(dueDate(new Date('2026-12-07T22:30:00Z'))).toBe('2026-12-11') // already the 8th in Baghdad
    expect(dueDate(new Date('2026-12-30T09:00:00Z'), 4)).toBe('2027-01-03')
  })
  it('allows only 3 or 4 days as an interval', () => expect(() => dueDate(new Date(), 5)).toThrow())
})

describe('Instagram input', () => {
  it('is optional', () => expect(instagramHandle('  ')).toBe(''))
  it.each([
    '@Shop.Name_1', 'shop.name_1', 'https://www.instagram.com/shop.name_1/', 'instagram.com/Shop.Name_1?igsh=abc', 'HTTPS://Instagram.com/shop.name_1',
  ])('stores %s as one handle', input => expect(instagramHandle(input)).toBe('shop.name_1'))
  it.each(['two words', 'https://facebook.com/shop', 'instagram.com/', 'instagram.com/p/Cxyz', '@', 'a'.repeat(31), 'متجر', 'a..b', '.shop'])(
    'rejects %s with a clear message', input => expect(() => instagramHandle(input)).toThrow('Instagram'))
  it('builds the profile link', () => expect(instagramLink('shop')).toBe('https://www.instagram.com/shop/'))
})
