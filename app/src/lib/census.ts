/** Brand census (phone): per shop, tick which competitor brands are on the shelf (no price) and type brands not in our list.
 *  Nothing new is stored. Each ticked brand is one ordinary survey answer on a published "Brand census" survey
 *  (question `seen`, yes/no, required; optional text `other_brand`), saved through the existing offline queue and submit_solo_survey_v2. */
import { newSurveyDraft, type CaptureDraft, type CaptureSession, type SurveyVersion } from './capture-store'
import type { SurveyBrand } from './types'
import type { TypedAnswers } from './survey-fill'

export type CensusIds = { seen: string; other?: string }
export type CensusPick = { brandIds: string[]; typed: string[]; none: boolean }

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
      return { version: v, ids: { seen: seen.id, other: other?.id } }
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

/** Drafts ready to queue: one per ticked brand, one per typed brand (no brand id, name in `other_brand`), or one "none seen" answer. */
export function censusDrafts(session: CaptureSession, version: SurveyVersion, ids: CensusIds, pick: CensusPick) {
  const make = (brandId: string, answers: TypedAnswers) => ({
    draft: { ...newSurveyDraft(session), version_id: version.id, brand_id: brandId, contract: 2 as const } satisfies CaptureDraft, answers,
  })
  if (pick.none) return [make('', { [ids.seen]: false })]
  const typed = cleanTyped(pick.typed)
  if (typed.length && !ids.other) throw Error('The Brand census survey has no "other_brand" question, so typed brands cannot be saved.')
  const rows = [
    ...pick.brandIds.map(id => make(id, { [ids.seen]: true })),
    ...typed.map(name => make('', { [ids.seen]: true, [ids.other!]: name })),
  ]
  if (!rows.length) throw Error('Tick at least one brand, type one, or choose "No competitor brands here".')
  return rows
}
