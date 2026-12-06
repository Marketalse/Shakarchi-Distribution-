import { useMemo, useState } from 'react'
import { db } from '../lib/db'
import { queueSurveyDraft, type CaptureReference, type CaptureSession } from '../lib/capture-store'
import { censusDrafts, censusKey, censusVersion, cleanTyped, isPlaceholderBrand, matchBrand } from '../lib/census'
import { shelfModels } from '../lib/shelf-check'
import '../shelf-check.css'

type Props = {
  reference: CaptureReference
  session: CaptureSession
  /** Census rows already saved in this visit (see savedCensusKeys). Their models show ticked and locked, so a shop can be done in several rounds without counting twice. */
  saved: Set<string>
  /** Called after the answers are saved on this device, with how many were saved. */
  onSaved: (count: number) => void
  onCancel: () => void
}

/** Brand census: at this shop, tick the competitor brands on the shelf, then the models seen for each, and type any brand or model not in our list. No prices here.
 *  Saves ordinary survey answers (one per brand and model) through the existing offline queue. */
export function BrandCensus({ reference, session, saved, onSaved, onCancel }: Props) {
  const found = useMemo(() => censusVersion(reference.versions), [reference.versions])
  const brands = useMemo(() => reference.brands.filter(b => !b.is_own && b.active && !isPlaceholderBrand(b)), [reference.brands])
  const products = reference.products ?? []
  const [search, setSearch] = useState('')
  const [ticked, setTicked] = useState<string[]>([])
  const [models, setModels] = useState<Record<string, string[]>>({})
  const [typed, setTyped] = useState<{ name: string; models: string[] }[]>([])
  const [typing, setTyping] = useState('')
  const [typingModel, setTypingModel] = useState('')
  const [modelTyping, setModelTyping] = useState<Record<string, string>>({})
  const [modelFilter, setModelFilter] = useState<Record<string, string>>({})
  const [none, setNone] = useState(false)
  const [error, setError] = useState(''), [busy, setBusy] = useState(false)

  if (!found) return <section className="shelf-check"><p>The Brand census survey is not ready on this phone yet. Sync once and try again.</p><button type="button" onClick={onCancel}>Back</button></section>

  const filter = search.trim().toLowerCase()
  const shown = brands.filter(b => !filter || b.name.toLowerCase().includes(filter)).sort((a, b) => a.name.localeCompare(b.name))
  const count = ticked.length + typed.length
  const toggle = (id: string) => { setError(''); setNone(false); setTicked(t => t.includes(id) ? t.filter(x => x !== id) : [...t, id]) }
  const toggleModel = (key: string, name: string) => setModels(m => ({ ...m, [key]: (m[key] ?? []).includes(name) ? m[key].filter(x => x !== name) : [...(m[key] ?? []), name] }))
  function addBrand() {
    const name = cleanTyped([typing])[0], model = cleanTyped([typingModel])[0]
    if (!name) return
    const known = matchBrand(name, brands)
    if (known) {
      if (!ticked.includes(known.id)) toggle(known.id)
      if (model) setModels(m => ({ ...m, [known.id]: cleanTyped([...(m[known.id] ?? []), model]) }))
    } else {
      setNone(false); setError('')
      setTyped(t => t.some(x => x.name.toLowerCase() === name.toLowerCase()) ? t.map(x => x.name.toLowerCase() === name.toLowerCase() && model ? { ...x, models: cleanTyped([...x.models, model]) } : x) : [...t, { name, models: model ? [model] : [] }])
    }
    setTyping(''); setTypingModel('')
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
      const drafts = censusDrafts(session, found!.version, found!.ids, pick, saved, reference.brands.find(isPlaceholderBrand)?.id ?? '')
      for (const { draft, answers } of drafts) await queueSurveyDraft(db, draft, answers)
      onSaved(drafts.length)
    } catch (failure) { setError((failure as Error).message); setBusy(false) }
  }
  const modelBox = (key: string, brandId: string, typedName: string, listed: string[], chosen: string[]) => {
    const all = [...listed, ...chosen.filter(c => !listed.includes(c))]
    const f = (modelFilter[key] ?? '').trim().toLowerCase()
    const list = f ? all.filter(n => n.toLowerCase().includes(f)) : all
    return <div className="shelf-model on census-models">
      <strong>Tick the models you see ({chosen.length} ticked)</strong>
      {all.length > 8 && <label>Find a model<input value={modelFilter[key] ?? ''} onChange={e => setModelFilter(m => ({ ...m, [key]: e.target.value }))} placeholder="Type to search" /></label>}
      <div className="census-list" role="group" aria-label="Models seen">{list.map(n => {
        const done = saved.has(censusKey(brandId, typedName, n))
        return <label key={n} className={'census-row' + (done || chosen.includes(n) ? ' on' : '')}><input type="checkbox" checked={done || chosen.includes(n)} disabled={done || busy} onChange={() => toggleModel(key, n)} /><span>{n}{done ? ' (saved)' : ''}</span></label>
      })}</div>
      {!list.length && <p className="muted">No model matches. Type it below.</p>}
      <label>Model not in the list<input value={modelTyping[key] ?? ''} onChange={e => setModelTyping(m => ({ ...m, [key]: e.target.value }))} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addModel(key) } }} placeholder="Model name" maxLength={60} /></label>
      <button type="button" className="shelf-chip" disabled={!(modelTyping[key] ?? '').trim() || busy} onClick={() => addModel(key)}>Add this model</button>
    </div>
  }
  const modelCount = ticked.reduce((n, id) => n + (models[id] ?? []).length, 0) + typed.reduce((n, t) => n + t.models.length, 0)

  return <section className="shelf-check">
    <div className="shelf-head"><strong>Brand census</strong><button type="button" className="link" disabled={busy} onClick={onCancel}>Cancel</button></div>
    <div className="form">
      <p className="muted">A shop can have many brands and many models. Tick each brand you see, then its models. A ✓ on a brand means some of it is already saved for this visit. No prices here. Brand not in the list? Type it below.</p>
      <label>Find a brand<input value={search} onChange={e => setSearch(e.target.value)} placeholder="Type to search" /></label>
      <div className="shelf-chips">{shown.map(b => {
        const before = [...saved].some(k => k.startsWith(censusKey(b.id, '', '')))
        return <button type="button" key={b.id} className="shelf-chip" disabled={busy} aria-pressed={ticked.includes(b.id)} onClick={() => toggle(b.id)}>{b.name}{before && !ticked.includes(b.id) ? ' ✓' : ''}</button>
      })}</div>
      {!shown.length && <p className="muted">No brand matches. Type it below to add it.</p>}
      <label>Brand not in the list<input value={typing} onChange={e => setTyping(e.target.value)} placeholder="Brand name" maxLength={60} /></label>
      <label>Its model (optional)<input value={typingModel} onChange={e => setTypingModel(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addBrand() } }} placeholder="Model name" maxLength={60} /></label>
      <button type="button" className="shelf-chip" disabled={!typing.trim() || busy} onClick={addBrand}>Add this brand and model</button>
      {ticked.map(id => {
        const brand = brands.find(b => b.id === id)
        return brand && <details key={id} className="shelf-model on" open={!(models[id] ?? []).length}><summary><strong>{brand.name}</strong><span>{(models[id] ?? []).length ? `${models[id].length} models` : 'brand only'}</span></summary>{modelBox(id, id, '', shelfModels(products, id).map(m => m.name), models[id] ?? [])}</details>
      })}
      {typed.map(t => <details key={t.name} className="shelf-model on" open={!t.models.length}><summary><strong>{t.name} (new)</strong><span>{t.models.length ? `${t.models.length} models` : 'brand only'}</span></summary>
        {modelBox('typed:' + t.name, '', t.name, [], t.models)}
        <button type="button" className="link" onClick={() => setTyped(all => all.filter(x => x.name !== t.name))}>Remove this brand</button></details>)}
      <button type="button" className="shelf-chip" aria-pressed={none} disabled={busy || count > 0} onClick={() => { setError(''); setNone(v => !v) }}>No competitor brands here</button>
      {error && <p className="error" role="alert">{error}</p>}
      <button type="button" className="primary wide" disabled={busy || (!count && !none)} onClick={() => void save()}>{busy ? 'Saving…' : none ? 'Save census' : `Save census (${count} ${count === 1 ? 'brand' : 'brands'}, ${modelCount} ${modelCount === 1 ? 'model' : 'models'})`}</button>
    </div>
  </section>
}
