/** Phone side of the Survey Build Lab: turn SurveyJS answers into the typed answer object the server checks,
 *  and move drafts between the stored string form and SurveyJS values. The server (submit_solo_survey_v2) checks everything again. */
import type { FlatQuestion } from './survey-responses'

export type TypedAnswers = Record<string, string | number | boolean>
const empty = (v: unknown) => v === undefined || v === null || (typeof v === 'string' && v.trim() === '')

export function answersFromSurvey(questions: FlatQuestion[], data: Record<string, unknown>): TypedAnswers {
  const out: TypedAnswers = {}
  for (const q of questions) {
    const raw = data[q.id]
    if (empty(raw)) { if (q.required) throw Error('Answer required: ' + q.label); continue }
    if (q.type === 'number') {
      const n = typeof raw === 'number' ? raw : Number(String(raw).trim())
      if (!Number.isFinite(n)) throw Error('Enter a valid number: ' + q.label)
      out[q.id] = n
    } else if (q.type === 'scale') {
      const n = typeof raw === 'number' ? raw : Number(String(raw).trim())
      if (!Number.isInteger(n) || n < 1 || n > (q.max ?? 5)) throw Error('Pick a value on the scale: ' + q.label)
      out[q.id] = n
    } else if (q.type === 'boolean') {
      if (raw !== true && raw !== false && raw !== 'true' && raw !== 'false') throw Error('Choose yes or no: ' + q.label)
      out[q.id] = raw === true || raw === 'true'
    } else if (q.type === 'choice') {
      if (!q.options?.includes(String(raw))) throw Error('Choose an available answer: ' + q.label)
      out[q.id] = String(raw)
    } else if (q.type === 'date') {
      const s = String(raw).trim()
      if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s + 'T00:00:00Z'))) throw Error('Enter a valid date: ' + q.label)
      out[q.id] = s
    } else out[q.id] = String(raw).trim()
  }
  return out
}

/** Drafts keep answers as strings (as the older form did). */
export function rawFromSurvey(data: Record<string, unknown>): Record<string, string> {
  return Object.fromEntries(Object.entries(data).filter(([, v]) => !empty(v)).map(([k, v]) => [k, String(v)]))
}

/** Values to put back into SurveyJS when a draft is reopened. */
export function surveyDataFromRaw(questions: FlatQuestion[], raw: Record<string, string>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const q of questions) {
    const v = raw[q.id]
    if (v === undefined || v === '') continue
    out[q.id] = q.type === 'number' || q.type === 'scale' ? Number(v) : q.type === 'boolean' ? v === 'true' : v
  }
  return out
}
