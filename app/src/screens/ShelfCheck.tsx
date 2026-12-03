import { useMemo, useState } from 'react'
import { db } from '../lib/db'
import { queueSurveyDraft, type CaptureReference, type CaptureSession } from '../lib/capture-store'
import { shelfDrafts, shelfModels, shelfRows, shelfVersion, type ShelfEntry } from '../lib/shelf-check'
import '../shelf-check.css'

type Props = {
  reference: CaptureReference
  session: CaptureSession
  /** Called after the answers are saved on this device, with how many were saved. */
  onSaved: (count: number) => void
  onCancel: () => void
}

/** Competitor shelf check: pick a competitor, type the shelf price once per model and tick the flavors seen.
 *  Saves ordinary competitor-survey answers (one per ticked flavor) through the existing offline queue. */
export function ShelfCheck({ reference, session, onSaved, onCancel }: Props) {
  const found = useMemo(() => shelfVersion(reference.versions), [reference.versions])
  const products = reference.products ?? []
  const brands = useMemo(() => reference.brands.filter(b => products.some(p => p.brand_id === b.id)), [reference.brands, products])
  const [brandId, setBrandId] = useState('')
  const [entries, setEntries] = useState<Record<string, ShelfEntry>>({})
  const [filters, setFilters] = useState<Record<string, string>>({})
  const [promotion, setPromotion] = useState<boolean | null>(null)
  const [offer, setOffer] = useState('')
  const [step, setStep] = useState<'edit' | 'review'>('edit')
  const [error, setError] = useState(''), [busy, setBusy] = useState(false)
  const models = useMemo(() => brandId ? shelfModels(products, brandId) : [], [products, brandId])

  if (!found) return <section className="shelf-check"><p>The competitor survey is not ready on this phone yet. Sync once and try again.</p><button type="button" onClick={onCancel}>Back</button></section>

  const entry = (name: string): ShelfEntry => entries[name] ?? { price: '', ticked: [] }
  const setEntry = (name: string, next: Partial<ShelfEntry>) => { setError(''); setEntries(all => ({ ...all, [name]: { ...entry(name), ...next } })) }
  const toggle = (name: string, id: string) => { const now = entry(name).ticked; setEntry(name, { ticked: now.includes(id) ? now.filter(x => x !== id) : [...now, id] }) }

  function toReview() {
    try {
      shelfRows(models, entries)
      if (promotion === null) throw Error('Answer the promotion question: yes or no.')
      setError(''); setStep('review')
    } catch (failure) { setError((failure as Error).message) }
  }
  async function save() {
    if (busy || promotion === null) return
    setBusy(true); setError('')
    try {
      const rows = shelfRows(models, entries)
      const drafts = shelfDrafts(session, found!.version, found!.ids, brandId, rows, promotion, offer)
      for (const { draft, answers } of drafts) await queueSurveyDraft(db, draft, answers)
      onSaved(drafts.length)
    } catch (failure) { setError((failure as Error).message); setBusy(false) }
  }

  const rows = step === 'review' ? shelfRows(models, entries) : []
  const brandName = reference.brands.find(b => b.id === brandId)?.name ?? ''

  return <section className="shelf-check">
    <div className="shelf-head"><strong>Competitor shelf check</strong><button type="button" className="link" disabled={busy} onClick={onCancel}>Cancel</button></div>
    {step === 'edit' && <div className="form">
      <p className="muted">Pick the competitor. For each model, type the shelf price once and tick the flavors you see. Models you leave empty are not recorded.</p>
      <label>Competitor brand<select value={brandId} onChange={e => { setBrandId(e.target.value); setEntries({}); setFilters({}); setError('') }}><option value="">Choose competitor</option>{brands.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
      {models.map(model => {
        const e = entry(model.name), filter = (filters[model.name] ?? '').trim().toLowerCase()
        const shown = filter ? model.products.filter(p => p.flavour.toLowerCase().includes(filter)) : model.products
        return <details key={model.name} className={'shelf-model' + (e.ticked.length ? ' on' : '')} open={models.length === 1 || Boolean(e.ticked.length || e.price)}>
          <summary><strong>{model.name}</strong><span>{e.ticked.length ? `${e.ticked.length} ticked` : `${model.products.length} flavors`}</span></summary>
          <label>Shelf price (USD, each)<input inputMode="decimal" value={e.price} onChange={ev => setEntry(model.name, { price: ev.target.value })} placeholder="e.g. 5.50" /></label>
          {model.products.length > 8 && <label>Find a flavor<input value={filters[model.name] ?? ''} onChange={ev => setFilters(f => ({ ...f, [model.name]: ev.target.value }))} placeholder="Type to search" /></label>}
          <div className="shelf-chips">{shown.map(p => <button type="button" key={p.id} className="shelf-chip" aria-pressed={e.ticked.includes(p.id)} onClick={() => toggle(model.name, p.id)}>{p.flavour}</button>)}</div>
          {!shown.length && <p className="muted">No flavor matches.</p>}
        </details>
      })}
      {brandId && <fieldset className="shelf-promo"><legend>Is a promotion active on {brandName}?</legend>
        <div className="shelf-yesno"><button type="button" className="shelf-chip" aria-pressed={promotion === true} onClick={() => { setPromotion(true); setError('') }}>Yes</button><button type="button" className="shelf-chip" aria-pressed={promotion === false} onClick={() => { setPromotion(false); setError('') }}>No</button></div>
        {promotion === true && <label>Promotion details (optional)<input value={offer} onChange={e => setOffer(e.target.value)} /></label>}
        <p className="muted">Asked once and applied to every flavor saved.</p>
      </fieldset>}
      {error && <p className="error" role="alert">{error}</p>}
      <button type="button" className="primary wide" disabled={!brandId} onClick={toReview}>Review</button>
    </div>}
    {step === 'review' && <div className="form">
      <h3>{rows.length} {rows.length === 1 ? 'answer' : 'answers'} for {brandName}</h3>
      <p className="muted">One competitor answer per ticked flavor. Saved on this phone first, then synced.</p>
      <ul className="plain shelf-review">{rows.map(r => <li key={r.product.id}><strong>{r.product.product_line} · {r.product.flavour}</strong><span>${r.price.toFixed(2)} · available · promotion {promotion ? 'yes' : 'no'}</span></li>)}</ul>
      {error && <p className="error" role="alert">{error}</p>}
      <button type="button" className="primary wide" disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save shelf check'}</button>
      <button type="button" className="link" disabled={busy} onClick={() => setStep('edit')}>Back</button>
    </div>}
  </section>
}
