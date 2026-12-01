import { describe, expect, it } from 'vitest'
import { activeSwitchRequest } from './catalog-display'

const own = { id: 'p1', sku: 'SKU-1', brand_id: 'b1', product_line: 'Line', flavour: 'Mint', is_own_brand: true, selling_price: '9.95', cost_price: '6.00', items_per_half_pack: 5, packs_per_box: 10, puffs: null, units_per_carton: 100 }
describe('catalog active switch', () => {
  it('sends the whole record with only Active changed', () => {
    expect(activeSwitchRequest(own, false)).toEqual({ id: 'p1', currency: 'USD', sku: 'SKU-1', product_line: 'Line', flavour: 'Mint', brand_id: 'b1', is_own_brand: true, selling_price: '9.95', cost_price: '6.00', items_per_half_pack: 5, packs_per_box: 10, puffs: null, units_per_carton: 100, active: false })
  })
  it('keeps prices empty for competitor products, as the edit form does', () => {
    const r = activeSwitchRequest({ ...own, is_own_brand: false, selling_price: '1.00', cost_price: '2.00' }, true)
    expect(r.selling_price).toBeNull(); expect(r.cost_price).toBeNull(); expect(r.active).toBe(true)
  })
  it('refuses to turn on an own-brand product that has no selling price, and prices with extra decimals', () => {
    expect(() => activeSwitchRequest({ ...own, selling_price: null }, true)).toThrow(/selling price/)
    expect(() => activeSwitchRequest({ ...own, selling_price: '9.955' }, true)).toThrow(/two decimal/)
    expect(activeSwitchRequest({ ...own, selling_price: null }, false).active).toBe(false)
  })
  it('refuses a product with no SKU or brand instead of blanking it', () => {
    expect(() => activeSwitchRequest({ ...own, sku: null }, false)).toThrow(/Edit/)
    expect(() => activeSwitchRequest({ ...own, brand_id: null }, false)).toThrow(/Edit/)
  })
})
