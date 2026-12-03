/** Competitor shelf check (phone): enter a shelf price once per model and tick the flavors seen.
 *  Nothing new is stored. Each ticked flavor becomes one ordinary competitor-survey answer (price, available, promotion)
 *  saved through the existing offline queue and submit_solo_survey_v2, which checks everything again on the server. */
import { toEnglishDigits } from './digits'
import { newSurveyDraft, type CaptureDraft, type CaptureSession, type CompetitorProduct, type SurveyVersion } from './capture-store'
import type { TypedAnswers } from './survey-fill'

export type ShelfModel = { name: string; products: CompetitorProduct[] }
export type ShelfEntry = { price: string; ticked: string[] }
export type ShelfRow = { product: CompetitorProduct; price: number }
export type ShelfIds = { price: string; available: string; promotion: string; offer?: string }

/** A brand's models (product lines), each with its flavors, both sorted by name. */
export function shelfModels(products: CompetitorProduct[], brandId: string): ShelfModel[] {
  const byLine = new Map<string, CompetitorProduct[]>()
  for (const p of products) if (p.brand_id === brandId) byLine.set(p.product_line, [...(byLine.get(p.product_line) ?? []), p])
  return [...byLine.entries()]
    .map(([name, list]) => ({ name, products: list.sort((a, b) => a.flavour.localeCompare(b.flavour)) }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

/** The newest competitor-survey version whose questions the shelf check can answer completely (price, available, promotion; nothing else required). */
export function shelfVersion(versions: SurveyVersion[]): { version: SurveyVersion; ids: ShelfIds } | undefined {
  type Candidate = { version: SurveyVersion; ids: ShelfIds }
  const candidates: Candidate[] = versions
    .filter(v => v.definition && v.template_id)
    .map((v): Candidate | undefined => {
      const find = (id: string, type: string) => v.questions.find(q => q.id === id && q.type === type)
      const price = find('price', 'number'), available = find('available', 'boolean'), promotion = find('promotion', 'boolean')
      if (!price || !available || !promotion) return undefined
      const offer = v.questions.find(q => q.id === 'promotion_offer' && q.type === 'text')
      const known = new Set(['price', 'available', 'promotion', 'promotion_offer'])
      if (v.questions.some(q => q.required && !known.has(q.id))) return undefined
      return { version: v, ids: { price: price.id, available: available.id, promotion: promotion.id, offer: offer?.id } }
    })
    .filter((c): c is Candidate => Boolean(c))
  return candidates.sort((a, b) => (b.version.version_no ?? 0) - (a.version.version_no ?? 0))[0]
}

/** Prices are USD with at most two decimals; Arabic digits are accepted. Returns undefined when not a valid price above zero. */
export function parsePrice(text: string): number | undefined {
  const value = toEnglishDigits(text).trim().replace(',', '.')
  if (!/^\d+(\.\d{1,2})?$/.test(value)) return undefined
  const n = Number(value)
  return n > 0 ? n : undefined
}

/** One row per ticked flavor. A model with a price needs a flavor, a model with flavors needs a price; empty models are skipped. */
export function shelfRows(models: ShelfModel[], entries: Record<string, ShelfEntry>): ShelfRow[] {
  const rows: ShelfRow[] = []
  for (const model of models) {
    const entry = entries[model.name]
    if (!entry || (!entry.ticked.length && !entry.price.trim())) continue
    const price = parsePrice(entry.price)
    if (price === undefined) throw Error(`Enter a price above zero (up to 2 decimals) for ${model.name}.`)
    if (!entry.ticked.length) throw Error(`Tick at least one flavor for ${model.name}, or clear its price.`)
    for (const product of model.products) if (entry.ticked.includes(product.id)) rows.push({ product, price })
  }
  if (!rows.length) throw Error('Add a price and tick at least one flavor.')
  return rows
}

export function shelfAnswers(ids: ShelfIds, price: number, promotion: boolean, offer: string): TypedAnswers {
  const answers: TypedAnswers = { [ids.price]: price, [ids.available]: true, [ids.promotion]: promotion }
  if (promotion && ids.offer && offer.trim()) answers[ids.offer] = offer.trim()
  return answers
}

/** Drafts ready to queue: one per row, all in the same visit, tied to the competitor and the exact product. */
export function shelfDrafts(session: CaptureSession, version: SurveyVersion, ids: ShelfIds, brandId: string, rows: ShelfRow[], promotion: boolean, offer: string) {
  return rows.map(row => ({
    draft: { ...newSurveyDraft(session), version_id: version.id, brand_id: brandId, product_id: row.product.id, contract: 2 as const } satisfies CaptureDraft,
    answers: shelfAnswers(ids, row.price, promotion, offer),
  }))
}
