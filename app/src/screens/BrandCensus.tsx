import { useMemo, useState } from 'react'
import { db } from '../lib/db'
import { queueSurveyDraft, type CaptureReference, type CaptureSession } from '../lib/capture-store'
import { censusDrafts, censusVersion, cleanTyped, matchBrand } from '../lib/census'
import { shelfModels } from '../lib/shelf-check'
import '../shelf-check.css'

type Props = {
  reference: CaptureReference
  session: CaptureSession
  /** Brand ids already counted in this visit (their answers are saved), shown ticked and locked. */
  already: string[]
  /** Called after the answers are saved on this device, with how many were saved. */
  onSaved: (count: number) => void
  onCancel: () => void
}

/** Brand census: at this shop, tick the competitor brands on the shelf, then the models seen for each, and type any brand or model not in our list. No prices here.
 *  Saves ordinary survey answers (one per brand and model) through the existing offline queue. */
export function BrandCensus({ reference, session, already, onSaved, onCancel }: Props) {
  const found = useMemo(() => censusVersion(reference.versions), [reference.versions])
  const brands = useMemo(() => reference.brands.filter(b => !b.is_own && b.active), [reference.brands])
  const products = reference.products ?? []
  const [search, setSearch] = useState('')
  const [ticked, setTicked] = useState<string[]>([])
  const [models, setModels] = useState<Record<string, string[]>>({})
  const [typed, setTyped] = useState<{ name: string; models: string[] }[]>([])
  const [typing, setTyping] = useState('')
  const [modelTyping, setModelTyping] = useState<Record<string, string>>({})
  const [none, setNone] = useState(false)
  const [error, setError] = useState(''), [busy, setBusy] = useState(false)

  if (!found) return <section className="shelf-check"><p>The Brand census survey is not ready on this phone yet. Sync once and try again.</p><button type="button" onClick={onCancel}>Back</button></section>

  const filter = search.trim().toLowerCase()
  const shown = brands.filter(b => !filter || b.name.toLowerCase().includes(filter)).sort((a, b) => a.name.localeCompare(b.name))
  const count = ticked.length + typed.length
  const toggle = (id: string) => { setError(''); setNone(false); setTicked(t => t.includes(id) ? t.filter(x => x !== id) : [...t, id]) }
  const toggleModel = (key: string, name: string) => setModels(m => ({ ...m, [key]: (m[key] ?? []).includes(name) ? m[key].filter(x => x !== name) : [...(m[key] ?? []), name] }))
  function addBrand() {
    const name = cleanTyped([typing])[0]
    if (!name) return
    const known = matchBrand(name, brands)
    if (known) { if (!already.includes(known.id) && !ticked.includes(known.id)) toggle(known.id); setTyping(''); return }
    setNone(false); setError(''); setTyped(t => t.some(x => x.name.toLowerCase() === name.toLowerCase()) ? t : [...t, { name, models: [] }]); setTyping('')
  }
  function addModel(key: string) {
    const name = cleanTyped([modelTyping[key] ?? ''])[0]
    if (!name) return
    if (key.startsWith('typed:')) setTyped(t => t.map(x => 'typed:' + x.name === key ? { ...x, models: cleanTyped([...x.models, name]) } : x))
    else setModels(m => ({ ...m, [key]: cleanTyped([...(m[key] ?? []), name]) }))
    setModelTyping(m => ({ ...m, [key]: '' }))
  }
  async function save() {
    if (busy) return
    setBusy(true); setError('')
    try {
      const pick = { brands: ticked.map(id => ({ brandId: id, models: models[id] ?? [] })), typed, none }
      const drafts = censusDrafts(session, found!.version, found!.ids, pick)
      for (const { draft, answers } of drafts) await queueSurveyDraft(db, draft, answers)
      onSaved(drafts.length)
    } catch (failure) { setError((failure as Error).message); setBusy(false) }
  }
  const modelBox = (key: string, listed: string[], chosen: string[]) => <div className="shelf-model on census-models">
    <strong>Models seen (optional)</strong>
    <div className="shelf-chips">{[...listed, ...chosen.filter(c => !listed.includes(c))].map(n => <button type="button" key={n} className="shelf-chip" aria-pressed={chosen.includes(n)} disabled={busy} onClick={() => toggleModel(key, n)}>{n}</button>)}</div>
    <label>Model not in the list<input value={modelTyping[key] ?? ''} onChange={e => setModelTyping(m => ({ ...m, [key]: e.target.value }))} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addModel(key) } }} placeholder="Model name" maxLength={60} /></label>
    <button type="button" className="shelf-chip" disabled={!(modelTyping[key] ?? '').trim() || busy} onClick={() => addModel(key)}>Add this model</button>
  </div>

  return <section className="shelf-check">
    <div className="shelf-head"><strong>Brand census</strong><button type="button" className="link" disabled={busy} onClick={onCancel}>Cancel</button></div>
    <div className="form">
      <p className="muted">Tick every competitor brand you see in this shop, then the models. No prices here. Brand not in the list? Type it below.</p>
      <label>Find a brand<input value={search} onChange={e => setSearch(e.target.value)} placeholder="Type to search" /></label>
      <div className="shelf-chips">{shown.map(b => {
        const done = already.includes(b.id)
        return <button type="button" key={b.id} className="shelf-chip" disabled={done || busy} aria-pressed={done || ticked.includes(b.id)} onClick={() => toggle(b.id)}>{b.name}</button>
      })}</div>
      {!shown.length && <p className="muted">No brand matches. Type it below to add it.</p>}
      <label>Other brand (not in the list)<input value={typing} onChange={e => setTyping(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addBrand() } }} placeholder="Brand name" maxLength={60} /></label>
      <button type="button" className="shelf-chip" disabled={!typing.trim() || busy} onClick={addBrand}>Add this brand</button>
      {ticked.map(id => {
        const brand = brands.find(b => b.id === id)
        return brand && <details key={id} className="shelf-model on" open><summary><strong>{brand.name}</strong><span>{(models[id] ?? []).length ? `${models[id].length} models` : 'brand only'}</span></summary>{modelBox(id, shelfModels(products, id).map(m => m.name), models[id] ?? [])}</details>
      })}
      {typed.map(t => <details key={t.name} className="shelf-model on" open><summary><strong>{t.name} (new)</strong><span>{t.models.length ? `${t.models.length} models` : 'brand only'}</span></summary>
        {modelBox('typed:' + t.name, [], t.models)}
        <button type="button" className="link" onClick={() => setTyped(all => all.filter(x => x.name !== t.name))}>Remove this brand</button></details>)}
      <button type="button" className="shelf-chip" aria-pressed={none} disabled={busy || count > 0} onClick={() => { setError(''); setNone(v => !v) }}>No competitor brands here</button>
      {error && <p className="error" role="alert">{error}</p>}
      <button type="button" className="primary wide" disabled={busy || (!count && !none)} onClick={() => void save()}>{busy ? 'Saving…' : none ? 'Save census' : `Save census (${count} ${count === 1 ? 'brand' : 'brands'})`}</button>
    </div>
  </section>
}
