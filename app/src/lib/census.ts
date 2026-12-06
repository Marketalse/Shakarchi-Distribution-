/** Brand census (phone): per shop, tick which competitor brands are on the shelf (no price) and type brands not in our list.
 *  Nothing new is stored. Each ticked brand is one ordinary survey answer on a published "Brand census" survey
 *  (question `seen`, yes/no, required; optional text `other_brand` and `model`), saved through the existing offline queue and submit_solo_survey_v2. */
import { newSurveyDraft, type CaptureDraft, type CaptureSession, type SurveyVersion } from './capture-store'
import type { SurveyBrand } from './types'
import type { TypedAnswers } from './survey-fill'

/** Typed brands are saved under this one placeholder brand (the database needs a listed brand); the real name goes in `other_brand`. */
export const PLACEHOLDER_BRAND = 'Not in list (typed)'
export const isPlaceholderBrand = (b: { name: string }) => b.name === PLACEHOLDER_BRAND
export type CensusIds = { seen: string; other?: string; model?: string }
/** `models` are the model names seen for that brand (typed or picked); none means the brand was seen but the model is unknown. */
export type CensusBrand = { brandId: string; models: string[] }
export type CensusTyped = { name: string; models: string[] }
export type CensusPick = { brands: CensusBrand[]; typed: CensusTyped[]; none: boolean }

/** The newest published survey the census can answer completely: a required yes/no `seen`, nothing else required. */
export function censusVersion(versions: SurveyVersion[]): { version: SurveyVersion; ids: CensusIds } | undefined {
  type Candidate = { version: SurveyVersion; ids: CensusIds }
  return versions
    .filter(v => v.definition && v.template_id)
    .map((v): Candidate | undefined => {
      const seen = v.questions.find(q => q.id === 'seen' && q.type === 'boolean')
      if (!seen) return undefined
      const other = v.questions.find(q => q.id === 'other_brand' && q.type === 'text')
      if (v.questions.some(q => q.required && q.id !== 'seen')) return undefined
      const model = v.questions.find(q => q.id === 'model' && q.type === 'text')
      return { version: v, ids: { seen: seen.id, other: other?.id, model: model?.id } }
    })
    .filter((c): c is Candidate => Boolean(c))
    .sort((a, b) => (b.version.version_no ?? 0) - (a.version.version_no ?? 0))[0]
}

/** Typed brand names: trimmed, single spaces, no repeats (ignoring case), at most 60 characters. */
export function cleanTyped(names: string[]): string[] {
  const seen = new Set<string>(), out: string[] = []
  for (const raw of names) {
    const name = raw.replace(/\s+/g, ' ').trim().slice(0, 60)
    if (name && !seen.has(name.toLowerCase())) { seen.add(name.toLowerCase()); out.push(name) }
  }
  return out
}

/** A typed name that already matches one of our brands (ignoring case) is the same brand: tick it instead. */
export function matchBrand(name: string, brands: SurveyBrand[]): SurveyBrand | undefined {
  const key = name.replace(/\s+/g, ' ').trim().toLowerCase()
  return brands.find(b => b.name.trim().toLowerCase() === key)
}

/** Key of one census row: brand id (or the typed brand name) and model, lower case. A brand-only row has an empty model. */
export const censusKey = (brandId: string, typedName: string, model: string) => (typedName.trim() ? 'typed:' + typedName.trim().toLowerCase() : brandId) + '|' + model.trim().toLowerCase()
/** Keys of census answers already saved in this visit (queued or synced), read from the drafts. */
export function savedCensusKeys(drafts: CaptureDraft[], version: SurveyVersion, ids: CensusIds): Set<string> {
  const keys = new Set<string>()
  for (const d of drafts) {
    if (d.version_id !== version.id || !['queued', 'synced'].includes(d.status) || d.answers?.[ids.seen] !== true) continue
    keys.add(censusKey(d.brand_id, String(d.answers?.[ids.other ?? ''] ?? ''), String(d.answers?.[ids.model ?? ''] ?? '')))
  }
  return keys
}

/** Drafts ready to queue: one per brand and model seen. A brand with no model gets one brand-only answer. A typed brand is saved under the placeholder brand with its name in `other_brand`. Or one "none seen" answer. */
export function censusDrafts(session: CaptureSession, version: SurveyVersion, ids: CensusIds, pick: CensusPick, saved: Set<string> = new Set(), placeholderId = '') {
  const make = (brandId: string, answers: TypedAnswers) => ({
    draft: { ...newSurveyDraft(session), version_id: version.id, brand_id: brandId, contract: 2 as const } satisfies CaptureDraft, answers,
  })
  if (pick.none) return [make('', { [ids.seen]: false })]
  const typed = pick.typed.map(t => ({ name: cleanTyped([t.name])[0] ?? '', models: cleanTyped(t.models) })).filter(t => t.name)
  const anyModel = pick.brands.some(b => cleanTyped(b.models).length) || typed.some(t => t.models.length)
  if (typed.length && !placeholderId) throw Error('The "Not in list (typed)" brand is not on this phone yet. Sync once and try again.')
  if (typed.length && !ids.other) throw Error('The Brand census survey has no "other_brand" question, so typed brands cannot be saved.')
  if (anyModel && !ids.model) throw Error('The Brand census survey has no "model" question, so models cannot be saved.')
  const rows: ReturnType<typeof make>[] = []
  const fresh = (brandId: string, name: string, model: string) => !saved.has(censusKey(brandId, name, model))
  const anySaved = (brandId: string, name: string) => [...saved].some(k => k.startsWith(censusKey(brandId, name, '')))
  for (const b of pick.brands) {
    const models = cleanTyped(b.models)
    if (!models.length && !anySaved(b.brandId, '')) rows.push(make(b.brandId, { [ids.seen]: true }))
    for (const m of models) if (fresh(b.brandId, '', m)) rows.push(make(b.brandId, { [ids.seen]: true, [ids.model!]: m }))
  }
  for (const t of typed) {
    if (!t.models.length && !anySaved('', t.name)) rows.push(make(placeholderId, { [ids.seen]: true, [ids.other!]: t.name }))
    for (const m of t.models) if (fresh('', t.name, m)) rows.push(make(placeholderId, { [ids.seen]: true, [ids.other!]: t.name, [ids.model!]: m }))
  }
  if (!rows.length) throw Error(saved.size ? 'Nothing new to save. Tick another brand or model.' : 'Tick at least one brand, type one, or choose "No competitor brands here".')
  return rows
}
