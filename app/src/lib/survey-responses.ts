/** Helpers for the Survey Build Lab Responses tab: filtering and showing answers exactly as submitted. */
export type FlatQuestion = { id: string; label: string; type: string; required?: boolean; options?: string[]; max?: number }
export type RunRow = { id: string; version_id: string; outlet_id: string; brand_id: string | null; product_id: string | null; answers: Record<string, unknown>; created_at: string; created_by: string | null; status: string | null; photo_path?: string | null }
export type RunFilters = { templateId: string; outletId: string; brandId: string; from: string; to: string }
export const NO_FILTERS: RunFilters = { templateId: '', outletId: '', brandId: '', from: '', to: '' }

const BAGHDAD = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Baghdad', year: 'numeric', month: '2-digit', day: '2-digit' })
/** Calendar day (YYYY-MM-DD) of a timestamp in Baghdad time. */
export const baghdadDay = (iso: string) => BAGHDAD.format(new Date(iso))

/** `templateId` may be a survey id, or 'legacy' for versions made before the Survey Build Lab. */
export function filterRuns(runs: RunRow[], filters: RunFilters, templateOf: (versionId: string) => string | null): RunRow[] {
  return runs.filter(r => {
    if (filters.templateId && (templateOf(r.version_id) ?? 'legacy') !== filters.templateId) return false
    if (filters.outletId && r.outlet_id !== filters.outletId) return false
    if (filters.brandId && r.brand_id !== filters.brandId) return false
    const day = baghdadDay(r.created_at)
    if (filters.from && day < filters.from) return false
    if (filters.to && day > filters.to) return false
    return true
  })
}

export function formatAnswer(question: FlatQuestion | undefined, value: unknown): string {
  if (value === null || value === undefined || value === '') return '—'
  if (question?.type === 'boolean' || typeof value === 'boolean') return value === true ? 'Yes' : value === false ? 'No' : String(value)
  if (question?.type === 'scale' && typeof value === 'number') return value + ' of ' + (question.max ?? 5)
  if (question?.type === 'date' && typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', dateStyle: 'medium' }).format(new Date(value + 'T00:00:00Z'))
  }
  return String(value)
}

/** Question and answer rows in the order of the survey version the response was made on. Answers with no matching question are kept and flagged. */
export function answerRows(questions: FlatQuestion[], answers: Record<string, unknown>): { label: string; value: string; known: boolean }[] {
  const rows = questions.map(q => ({ label: q.label, value: formatAnswer(q, answers[q.id]), known: true }))
  for (const key of Object.keys(answers)) {
    if (!questions.some(q => q.id === key)) rows.push({ label: key, value: formatAnswer(undefined, answers[key]), known: false })
  }
  return rows
}
