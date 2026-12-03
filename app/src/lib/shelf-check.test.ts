import { describe, expect, it } from 'vitest'
import { parsePrice, shelfAnswers, shelfDrafts, shelfModels, shelfRows, shelfVersion } from './shelf-check'
import type { CaptureSession, CompetitorProduct, SurveyVersion } from './capture-store'

const products: CompetitorProduct[] = [
  { id: 'p1', brand_id: 'b1', product_line: 'PULSE', flavour: 'Punch' },
  { id: 'p2', brand_id: 'b1', product_line: 'PULSE', flavour: 'Banana Ice' },
  { id: 'p3', brand_id: 'b1', product_line: 'PULSE X', flavour: 'Cool Mint' },
  { id: 'p4', brand_id: 'b2', product_line: 'AIR', flavour: 'Grape Ice' },
]
const q = (id: string, type: string, required: boolean) => ({ id, label: id, type, required })
const competitor = (no: number, extra: ReturnType<typeof q>[] = []): SurveyVersion => ({
  id: 'v' + no, title: 'Competitor survey', template_id: 't1', version_no: no, definition: { title: 'x', elements: [] } as never,
  questions: [q('price', 'number', true), q('available', 'boolean', true), q('promotion', 'boolean', true), q('promotion_offer', 'text', false), ...extra],
})
const session = { id: 's1', owner_id: 'o1', outlet_id: 'out1', opened_at: '2026-12-03T00:00:00Z', finish_operation_id: 'f1' } as CaptureSession

describe('shelf check models', () => {
  it('groups one brand by model and sorts models and flavors', () => {
    const models = shelfModels(products, 'b1')
    expect(models.map(m => m.name)).toEqual(['PULSE', 'PULSE X'])
    expect(models[0].products.map(p => p.flavour)).toEqual(['Banana Ice', 'Punch'])
    expect(shelfModels(products, 'none')).toEqual([])
  })
})

describe('shelf check survey version', () => {
  it('uses the newest version it can answer completely', () => {
    expect(shelfVersion([competitor(1), competitor(2)])?.version.id).toBe('v2')
    expect(shelfVersion([competitor(1)])?.ids).toEqual({ price: 'price', available: 'available', promotion: 'promotion', offer: 'promotion_offer' })
  })
  it('skips versions with another required question, missing questions, or no Survey Build Lab definition', () => {
    expect(shelfVersion([competitor(1, [q('size', 'choice', true)])])).toBeUndefined()
    expect(shelfVersion([{ ...competitor(1), questions: [q('price', 'number', true)] }])).toBeUndefined()
    expect(shelfVersion([{ ...competitor(1), definition: null }])).toBeUndefined()
    expect(shelfVersion([competitor(1, [q('size', 'choice', true)]), competitor(2)])?.version.id).toBe('v2')
  })
})

describe('shelf check price and rows', () => {
  it('accepts USD with up to 2 decimals and Arabic digits, refuses the rest', () => {
    expect(parsePrice('5.5')).toBe(5.5)
    expect(parsePrice(' 4,25 ')).toBe(4.25)
    expect(parsePrice('٣٫٥'.replace('٫', '.'))).toBe(3.5)
    for (const bad of ['', '0', '-1', '1.234', 'abc', '1e3']) expect(parsePrice(bad)).toBeUndefined()
  })
  it('makes one row per ticked flavor with the model price and skips empty models', () => {
    const models = shelfModels(products, 'b1')
    const rows = shelfRows(models, { PULSE: { price: '5.5', ticked: ['p1', 'p2'] }, 'PULSE X': { price: '', ticked: [] } })
    expect(rows.map(r => [r.product.id, r.price])).toEqual([['p2', 5.5], ['p1', 5.5]])
  })
  it('refuses a price without a flavor, a flavor without a price, and an empty check', () => {
    const models = shelfModels(products, 'b1')
    expect(() => shelfRows(models, { PULSE: { price: '5', ticked: [] } })).toThrow('Tick at least one flavor for PULSE')
    expect(() => shelfRows(models, { PULSE: { price: '', ticked: ['p1'] } })).toThrow('Enter a price above zero (up to 2 decimals) for PULSE')
    expect(() => shelfRows(models, { PULSE: { price: '0', ticked: ['p1'] } })).toThrow('Enter a price above zero')
    expect(() => shelfRows(models, {})).toThrow('Add a price and tick at least one flavor')
  })
})

describe('shelf check drafts', () => {
  it('builds ordinary contract-2 drafts: available yes, brand-level promotion, exact product, same visit', () => {
    const { version, ids } = shelfVersion([competitor(1)])!
    const models = shelfModels(products, 'b1')
    const rows = shelfRows(models, { PULSE: { price: '5.5', ticked: ['p1', 'p2'] }, 'PULSE X': { price: '6', ticked: ['p3'] } })
    const drafts = shelfDrafts(session, version, ids, 'b1', rows, true, ' 2 for 1 ')
    expect(drafts).toHaveLength(3)
    expect(drafts.map(d => d.draft.product_id)).toEqual(['p2', 'p1', 'p3'])
    expect(new Set(drafts.map(d => d.draft.id)).size).toBe(3)
    for (const d of drafts) expect(d.draft).toMatchObject({ session_id: 's1', outlet_id: 'out1', version_id: 'v1', brand_id: 'b1', contract: 2, status: 'editing' })
    expect(drafts[2].answers).toEqual({ price: 6, available: true, promotion: true, promotion_offer: '2 for 1' })
  })
  it('leaves promotion details out when there is no promotion', () => {
    expect(shelfAnswers({ price: 'price', available: 'available', promotion: 'promotion', offer: 'promotion_offer' }, 4, false, 'ignored')).toEqual({ price: 4, available: true, promotion: false })
  })
})
