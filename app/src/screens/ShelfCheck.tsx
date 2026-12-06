import { useMemo, useState } from 'react'
import { db } from '../lib/db'
import { queueSurveyDraft, type CaptureReference, type CaptureSession } from '../lib/capture-store'
import { shelfDrafts, shelfModels, shelfRows, shelfVersion, type ShelfEntry } from '../lib/shelf-check'
import { brandUse, byUse, flavourUse, lastModel, priceLooksOff, recentBrands, rememberShelf } from '../lib/shelf-memory'
import { parsePrice } from '../lib/shelf-check'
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
  const [brandSearch, setBrandSearch] = useState('')
  const [showAll, setShowAll] = useState<Record<string, boolean>>({})
  const [step, setStep] = useState<'edit' | 'review'>('edit')
  const [error, setError] = useState(''), [busy, setBusy] = useState(false)
  const flavourCount = useMemo(() => flavourUse(localStorage), [])
  const models = useMemo(() => {
    if (!brandId) return []
    // Models checked at this shop before come first, then the rest A to Z.
    return byUse(shelfModels(products, brandId), m => m.name, m => lastModel(localStorage, session.outlet_id, brandId, m.name) ? 1 : 0)
  }, [products, brandId, session.outlet_id])
  const orderedBrands = useMemo(() => {
    const recent = recentBrands(localStorage), use = brandUse(localStorage)
    const f = brandSearch.trim().toLowerCase()
    const list = brands.filter(b => !f || b.name.toLowerCase().includes(f))
    // Recent brands first (in the order used), then the rest most-used first, then A to Z.
    return [...list].sort((a, b) => (recent.includes(a.id) ? 0 : 1) - (recent.includes(b.id) ? 0 : 1) || (recent.indexOf(a.id) - recent.indexOf(b.id)) || (use[b.id] ?? 0) - (use[a.id] ?? 0) || a.name.localeCompare(b.name))
  }, [brands, brandSearch])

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
      rememberShelf(localStorage, session.outlet_id, brandId, models.map(m => ({ model: m.name, price: parsePrice(entry(m.name).price) ?? 0, ticked: entry(m.name).ticked })).filter(x => x.ticked.length && x.price > 0))
      onSaved(drafts.length)
    } catch (failure) { setError((failure as Error).message); setBusy(false) }
  }

  const rows = step === 'review' ? shelfRows(models, entries) : []
  const brandName = reference.brands.find(b => b.id === brandId)?.name ?? ''

  return <section className="shelf-check">
    <div className="shelf-head"><strong>Competitor shelf check</strong><button type="button" className="link" disabled={busy} onClick={onCancel}>Cancel</button></div>
    {step === 'edit' && <div className="form">
      <p className="muted">Pick the competitor. For each model, type the shelf price once and tick the flavors you see. Models you leave empty are not recorded.</p>
      {!brandId ? <>
        <label>Find a competitor<input value={brandSearch} onChange={e => setBrandSearch(e.target.value)} placeholder="Type to search" /></label>
        <div className="shelf-chips">{orderedBrands.map(b => <button type="button" key={b.id} className="shelf-chip" aria-pressed={false} onClick={() => { setBrandId(b.id); setEntries({}); setFilters({}); setShowAll({}); setError('') }}>{b.name}</button>)}</div>
        {!orderedBrands.length && <p className="muted">No competitor matches.</p>}
      </> : <p className="shelf-brand"><strong>{brandName}</strong> <button type="button" className="link" onClick={() => { setBrandId(''); setBrandSearch(''); setEntries({}); setFilters({}); setShowAll({}); setError('') }}>Change</button></p>}
      {models.map(model => {
        const e = entry(model.name), filter = (filters[model.name] ?? '').trim().toLowerCase()
        const shown = filter ? model.products.filter(p => p.flavour.toLowerCase().includes(filter)) : model.products
        // Ticked first, then the flavours this phone ticked most, then A to Z. Very long models start with 12.
        const sorted = byUse(shown, p => p.flavour, p => (e.ticked.includes(p.id) ? 1000 : 0) + (flavourCount[p.id] ?? 0))
        const visible = sorted.length > 30 && !filter && !showAll[model.name] ? sorted.slice(0, 12) : sorted
        const hidden = sorted.length - visible.length
        const last = lastModel(localStorage, session.outlet_id, brandId, model.name)
        const lastTicks = (last?.ticked ?? []).filter(id => model.products.some(p => p.id === id))
        const typedPrice = parsePrice(e.price)
        return <details key={model.name} className={'shelf-model' + (e.ticked.length ? ' on' : '')} open={models.length === 1 || Boolean(e.ticked.length || e.price)}>
          <summary><strong>{model.name}</strong><span>{e.ticked.length ? `${e.ticked.length} ticked` : `${model.products.length} flavors`}</span></summary>
          <label>Shelf price (USD, each)<input inputMode="decimal" value={e.price} onChange={ev => setEntry(model.name, { price: ev.target.value })} placeholder="e.g. 5.50" /></label>
          {last && !e.price.trim() && <button type="button" className="shelf-chip" onClick={() => setEntry(model.name, { price: String(last.price) })}>Last price here: ${last.price.toFixed(2)}. Use it</button>}
          {last && typedPrice !== undefined && priceLooksOff(typedPrice, last.price) && <p className="shelf-warn" role="status">Last time here this was ${last.price.toFixed(2)}. Check the price.</p>}
          {lastTicks.length > 0 && !e.ticked.length && <button type="button" className="shelf-chip" onClick={() => setEntry(model.name, { ticked: lastTicks })}>Same {lastTicks.length === 1 ? 'flavor' : lastTicks.length + ' flavors'} as last time</button>}
          {model.products.length > 8 && <label>Find a flavor<input value={filters[model.name] ?? ''} onChange={ev => setFilters(f => ({ ...f, [model.name]: ev.target.value }))} placeholder="Type to search" /></label>}
          <div className="shelf-chips">{visible.map(p => <button type="button" key={p.id} className="shelf-chip" aria-pressed={e.ticked.includes(p.id)} onClick={() => toggle(model.name, p.id)}>{p.flavour}</button>)}</div>
          {hidden > 0 && <button type="button" className="link" onClick={() => setShowAll(a => ({ ...a, [model.name]: true }))}>Show all {sorted.length} flavors</button>}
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
