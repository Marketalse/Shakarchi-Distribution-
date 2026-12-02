import { describe, expect, it } from 'vitest'
import { answerRows, baghdadDay, filterRuns, formatAnswer, NO_FILTERS, type RunRow } from './survey-responses'

const run = (over: Partial<RunRow>): RunRow => ({ id: 'r', version_id: 'v1', outlet_id: 'o1', brand_id: 'b1', product_id: null, answers: {}, created_at: '2026-12-01T10:00:00Z', created_by: 'u', status: 'submitted', ...over })
const templateOf = (v: string) => (v === 'v1' ? 't1' : v === 'v2' ? 't2' : null)

describe('survey responses', () => {
  it('uses the Baghdad calendar day, not UTC', () => {
    expect(baghdadDay('2026-12-01T22:30:00Z')).toBe('2026-12-02')
  })
  it('filters by survey, outlet, competitor and date, and groups old surveys as legacy', () => {
    const runs = [run({ id: 'a' }), run({ id: 'b', version_id: 'v2', outlet_id: 'o2' }), run({ id: 'c', version_id: 'old', brand_id: 'b2', created_at: '2026-12-05T10:00:00Z' })]
    const ids = (f: Partial<typeof NO_FILTERS>) => filterRuns(runs, { ...NO_FILTERS, ...f }, templateOf).map(r => r.id)
    expect(ids({})).toEqual(['a', 'b', 'c'])
    expect(ids({ templateId: 't1' })).toEqual(['a'])
    expect(ids({ templateId: 'legacy' })).toEqual(['c'])
    expect(ids({ outletId: 'o2' })).toEqual(['b'])
    expect(ids({ brandId: 'b2' })).toEqual(['c'])
    expect(ids({ from: '2026-12-02' })).toEqual(['c'])
    expect(ids({ to: '2026-12-01' })).toEqual(['a', 'b'])
  })
  it('shows answers as they were submitted, in the survey version order', () => {
    expect(formatAnswer({ id: 'a', label: 'A', type: 'boolean' }, true)).toBe('Yes')
    expect(formatAnswer({ id: 'a', label: 'A', type: 'boolean' }, false)).toBe('No')
    expect(formatAnswer({ id: 'd', label: 'D', type: 'date' }, '2026-12-01')).toBe('1 Dec 2026')
    expect(formatAnswer(undefined, null)).toBe('—')
    const questions = [{ id: 'price', label: 'Price', type: 'number' }, { id: 'available', label: 'Available?', type: 'boolean' }, { id: 'note', label: 'Note', type: 'text' }]
    expect(answerRows(questions, { available: true, price: 5.5, extra: 'x' })).toEqual([
      { label: 'Price', value: '5.5', known: true }, { label: 'Available?', value: 'Yes', known: true }, { label: 'Note', value: '—', known: true }, { label: 'extra', value: 'x', known: false },
    ])
  })
})
