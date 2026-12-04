import { describe, expect, it } from 'vitest'
import { likelyDuplicates } from './geo'
import type { Outlet } from './types'

const shop = (id: string, retail_name: string, lat: number, owner_phone?: string): Outlet => ({
  id, retail_name, owner_phone, lat, lng: 44, province: 'Erbil', area: 'A', outlet_type: 'Retail',
  relationship: 'prospect', credit_limit: 0, payment_terms_days: 0, assigned_rep: 'r', updated_at: '',
})
const here = { lat: 36, lng: 44 }

describe('likelyDuplicates', () => {
  it('ignores a different shop that is just nearby', () => {
    expect(likelyDuplicates([shop('1', 'Clever', 36.00004)], { retail_name: 'Al Noor', ...here }, 50)).toEqual([])
  })
  it('flags the same name close by', () => {
    const found = likelyDuplicates([shop('1', ' al  noor ', 36.00004)], { retail_name: 'Al Noor', ...here }, 50)
    expect(found.map((f) => f.id)).toEqual(['1'])
  })
  it('flags the same name only within the radius', () => {
    expect(likelyDuplicates([shop('1', 'Al Noor', 36.01)], { retail_name: 'Al Noor', ...here }, 50)).toEqual([])
  })
  it('matches a phone typed another way and across owner and staff numbers', () => {
    const far = { ...shop('1', 'Other', 36.5), owner_phone: '+9647701234567', staff_phone: '07811112222' }
    expect(likelyDuplicates([far], { retail_name: 'New', owner_phone: '٠٧٧٠١٢٣٤٥٦٧', ...here }, 50).map((f) => f.id)).toEqual(['1'])
    expect(likelyDuplicates([far], { retail_name: 'New', staff_phone: '07701234567', ...here }, 50).map((f) => f.id)).toEqual(['1'])
    expect(likelyDuplicates([far], { retail_name: 'New', owner_phone: '07811112222', ...here }, 50).map((f) => f.id)).toEqual(['1'])
  })
  it('ignores empty or different phones', () => {
    const far = { ...shop('1', 'Other', 36.5), owner_phone: '07701234567' }
    expect(likelyDuplicates([far], { retail_name: 'New', owner_phone: '07709999999', ...here }, 50)).toEqual([])
    expect(likelyDuplicates([{ ...far, owner_phone: '' }], { retail_name: 'New', owner_phone: '', ...here }, 50)).toEqual([])
  })
  it('flags the same owner phone even far away', () => {
    const found = likelyDuplicates([shop('1', 'Other', 36.5, '07701234567')], { retail_name: 'New', owner_phone: '07701234567', ...here }, 50)
    expect(found.map((f) => f.id)).toEqual(['1'])
  })
})
