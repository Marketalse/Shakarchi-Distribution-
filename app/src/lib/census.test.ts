import { describe, expect, it } from 'vitest'
import { censusDrafts, censusVersion, cleanTyped, matchBrand } from './census'
import type { CaptureSession, SurveyVersion } from './capture-store'

const q = (id: string, type: string, required: boolean) => ({ id, label: id, type, required })
const census = (no: number, extra: ReturnType<typeof q>[] = []): SurveyVersion => ({
  id: 'c' + no, title: 'Brand census', template_id: 't2', version_no: no, definition: { title: 'x', elements: [] } as never,
  questions: [q('seen', 'boolean', true), q('other_brand', 'text', false), ...extra],
})
const session = { id: 's1', owner_id: 'o1', outlet_id: 'out1', opened_at: '2026-12-06T00:00:00Z', finish_operation_id: 'f1' } as CaptureSession
const ids = { seen: 'seen', other: 'other_brand' }

describe('census version', () => {
  it('uses the newest version it can answer completely', () => {
    expect(censusVersion([census(1), census(2)])?.version.id).toBe('c2')
    expect(censusVersion([census(1, [q('x', 'text', true)])])).toBeUndefined()
    expect(censusVersion([{ ...census(1), questions: [q('price', 'number', true)] }])).toBeUndefined()
    expect(censusVersion([{ ...census(1), definition: null }])).toBeUndefined()
  })
})

describe('census answers', () => {
  it('makes one answer per ticked brand and per typed brand', () => {
    const rows = censusDrafts(session, census(1), ids, { brandIds: ['b1', 'b2'], typed: ['New Vape', 'new vape', ' Zed  Bar '], none: false })
    expect(rows.map(r => r.draft.brand_id)).toEqual(['b1', 'b2', '', ''])
    expect(rows[0].answers).toEqual({ seen: true })
    expect(rows[2].answers).toEqual({ seen: true, other_brand: 'New Vape' })
    expect(rows[3].answers).toEqual({ seen: true, other_brand: 'Zed Bar' })
    expect(new Set(rows.map(r => r.draft.id)).size).toBe(4)
  })
  it('saves a single "none seen" answer, and refuses an empty census', () => {
    expect(censusDrafts(session, census(1), ids, { brandIds: [], typed: [], none: true })[0].answers).toEqual({ seen: false })
    expect(() => censusDrafts(session, census(1), ids, { brandIds: [], typed: [], none: false })).toThrow(/Tick at least one/)
  })
  it('cannot save typed brands without the other_brand question', () => {
    expect(() => censusDrafts(session, census(1), { seen: 'seen' }, { brandIds: [], typed: ['X'], none: false })).toThrow(/other_brand/)
  })
})

describe('typed names', () => {
  it('cleans and matches known brands ignoring case', () => {
    expect(cleanTyped(['  a   b ', 'A B', '', 'c'])).toEqual(['a b', 'c'])
    expect(matchBrand('geek  bar', [{ id: 'b1', name: 'Geek Bar', is_own: false, active: true }])?.id).toBe('b1')
  })
})
