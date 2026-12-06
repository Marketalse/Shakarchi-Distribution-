import { describe, expect, it } from 'vitest'
import { PLACEHOLDER_BRAND, censusDrafts, censusKey, censusVersion, cleanTyped, matchBrand, savedCensusKeys } from './census'
import type { CaptureSession, SurveyVersion } from './capture-store'

const q = (id: string, type: string, required: boolean) => ({ id, label: id, type, required })
const census = (no: number, extra: ReturnType<typeof q>[] = []): SurveyVersion => ({
  id: 'c' + no, title: 'Brand census', template_id: 't2', version_no: no, definition: { title: 'x', elements: [] } as never,
  questions: [q('seen', 'boolean', true), q('other_brand', 'text', false), q('model', 'text', false), ...extra],
})
const session = { id: 's1', owner_id: 'o1', outlet_id: 'out1', opened_at: '2026-12-06T00:00:00Z', finish_operation_id: 'f1' } as CaptureSession
const ids = { seen: 'seen', other: 'other_brand', model: 'model' }

describe('census version', () => {
  it('uses the newest version it can answer completely', () => {
    expect(censusVersion([census(1), census(2)])?.version.id).toBe('c2')
    expect(censusVersion([census(1, [q('x', 'text', true)])])).toBeUndefined()
    expect(censusVersion([{ ...census(1), questions: [q('price', 'number', true)] }])).toBeUndefined()
    expect(censusVersion([{ ...census(1), definition: null }])).toBeUndefined()
  })
})

describe('census answers', () => {
  it('makes one answer per brand and model, brand-only when no model, and typed brands with their models', () => {
    const rows = censusDrafts(session, census(1), ids, {
      brands: [{ brandId: 'b1', models: ['PULSE', 'pulse', 'PULSE X'] }, { brandId: 'b2', models: [] }],
      typed: [{ name: ' New  Vape ', models: ['Z1'] }, { name: 'Zed Bar', models: [] }], none: false }, new Set(), 'ph')
    expect(rows.map(r => [r.draft.brand_id, r.answers])).toEqual([
      ['b1', { seen: true, model: 'PULSE' }], ['b1', { seen: true, model: 'PULSE X' }], ['b2', { seen: true }],
      ['ph', { seen: true, other_brand: 'New Vape', model: 'Z1' }], ['ph', { seen: true, other_brand: 'Zed Bar' }],
    ])
    expect(new Set(rows.map(r => r.draft.id)).size).toBe(5)
  })
  it('saves a single "none seen" answer, and refuses an empty census', () => {
    expect(censusDrafts(session, census(1), ids, { brands: [], typed: [], none: true })[0].answers).toEqual({ seen: false })
    expect(() => censusDrafts(session, census(1), ids, { brands: [], typed: [], none: false })).toThrow(/Tick at least one/)
  })
  it('cannot save typed brands or models when the survey lacks those questions', () => {
    expect(() => censusDrafts(session, census(1), { seen: 'seen', model: 'model' }, { brands: [], typed: [{ name: 'X', models: [] }], none: false }, new Set(), 'ph')).toThrow(/other_brand/)
    expect(() => censusDrafts(session, census(1), ids, { brands: [], typed: [{ name: 'X', models: [] }], none: false })).toThrow(/not on this phone/)
    expect(() => censusDrafts(session, census(1), { seen: 'seen' }, { brands: [{ brandId: 'b1', models: ['A'] }], typed: [], none: false })).toThrow(/"model"/)
  })
})

describe('typed names', () => {
  it('cleans and matches known brands ignoring case', () => {
    expect(cleanTyped(['  a   b ', 'A B', '', 'c'])).toEqual(['a b', 'c'])
    expect(matchBrand('geek  bar', [{ id: 'b1', name: 'Geek Bar', is_own: false, active: true }])?.id).toBe('b1')
  })
})

describe('several rounds in one visit', () => {
  it('does not save a brand and model twice, and a later model for the same brand is still saved', () => {
    const first = censusDrafts(session, census(1), ids, { brands: [{ brandId: 'b1', models: ['PULSE'] }], typed: [], none: false })
    const saved = savedCensusKeys(first.map(r => ({ ...r.draft, answers: r.answers, status: 'synced' as const })), census(1), ids)
    expect([...saved]).toEqual([censusKey('b1', '', 'PULSE')])
    const second = censusDrafts(session, census(1), ids, { brands: [{ brandId: 'b1', models: ['PULSE', 'PULSE X'] }], typed: [], none: false }, saved)
    expect(second.map(r => r.answers)).toEqual([{ seen: true, model: 'PULSE X' }])
    expect(() => censusDrafts(session, census(1), ids, { brands: [{ brandId: 'b1', models: ['PULSE'] }], typed: [], none: false }, saved)).toThrow(/Nothing new/)
    expect(() => censusDrafts(session, census(1), ids, { brands: [{ brandId: 'b1', models: [] }], typed: [], none: false }, saved)).toThrow(/Nothing new/)
  })
})

describe('typed brands saved under the placeholder', () => {
  it('count as already saved by their typed name, not by the placeholder id', () => {
    const rows = censusDrafts(session, census(1), ids, { brands: [], typed: [{ name: 'A', models: ['m'] }, { name: 'B', models: ['m'] }], none: false }, new Set(), 'ph')
    const saved = savedCensusKeys(rows.map(r => ({ ...r.draft, answers: r.answers, status: 'synced' as const })), census(1), ids)
    expect(saved.size).toBe(2)
    expect(() => censusDrafts(session, census(1), ids, { brands: [], typed: [{ name: 'a', models: ['M'] }], none: false }, saved, 'ph')).toThrow(/Nothing new/)
    expect(PLACEHOLDER_BRAND).toBe('Not in list (typed)')
  })
})
