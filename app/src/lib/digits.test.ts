import { describe, expect, it } from 'vitest'
import { toEnglishDigits } from './digits'
import { cleanPhone, phoneProblem } from './phone'
import { likelyDuplicates } from './geo'
import { dispatchNote } from './invoice-display'
import type { Outlet } from './types'

describe('English digits for phone numbers', () => {
  it('converts Arabic-Indic and Persian digits and leaves the rest alone', () => {
    expect(toEnglishDigits('٠٧٥٠٨٨٨٢٢٢٦')).toBe('07508882226')
    expect(toEnglishDigits('۰۷۷۱۲۳۴۵۶۷۸')).toBe('07712345678')
    expect(toEnglishDigits('0770 abc +964')).toBe('0770 abc +964')
  })
  it('turns typed Arabic digits into a valid 11-digit number instead of dropping them', () => {
    const typed = cleanPhone('٠٧٧١٢٣٤٥٦٧٨')
    expect(typed).toBe('07712345678')
    expect(phoneProblem(typed)).toBeUndefined()
  })
  it('puts an English phone in the dispatch note even when the saved one is Arabic-Indic', () => {
    const note = dispatchNote({ store: 'S', phone: '٠٧٥٠٨٨٨٢٢٢٦', location: 'L' }, [])
    expect(note).toContain('Phone: 07508882226')
  })
  it('matches an old Arabic-digit phone against the same number in English digits', () => {
    const shop = { id: '1', retail_name: 'Old', owner_phone: '٠٧٥٠٨٨٨٢٢٢٦', lat: 36.5, lng: 44 } as unknown as Outlet
    const found = likelyDuplicates([shop], { retail_name: 'New', owner_phone: '07508882226', lat: 36, lng: 44 }, 50)
    expect(found.map((f) => f.id)).toEqual(['1'])
  })
})
