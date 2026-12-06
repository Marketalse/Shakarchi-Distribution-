import { describe, expect, it } from 'vitest'
import { contactCard, whatsappLink } from './whatsapp'

describe('whatsapp helpers', () => {
  it('builds a wa.me link from any typed form of the number', () => {
    const want = 'https://wa.me/9647701234567'
    for (const p of ['07701234567', '+9647701234567', '009647701234567', '٠٧٧٠١٢٣٤٥٦٧']) expect(whatsappLink(p)).toBe(want)
    expect(whatsappLink('07701234567', 'Hi there')).toBe(want + '?text=Hi%20there')
  })
  it('returns nothing for a missing or short number', () => {
    expect(whatsappLink(undefined)).toBeUndefined()
    expect(whatsappLink('0770')).toBeUndefined()
    expect(contactCard('Shop', '')).toBeUndefined()
  })
  it('writes a vCard with the international number', () => {
    const card = contactCard('Al Noor; Shop', '07701234567', 'Retail')!
    expect(card).toContain('TEL;TYPE=CELL:+9647701234567')
    expect(card).toContain('FN:Al Noor  Shop')
    expect(card.startsWith('BEGIN:VCARD')).toBe(true)
  })
})
