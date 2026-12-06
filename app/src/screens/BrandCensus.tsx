import { useMemo, useState } from 'react'
import { db } from '../lib/db'
import { queueSurveyDraft, type CaptureReference, type CaptureSession } from '../lib/capture-store'
import { censusDrafts, censusVersion, cleanTyped, matchBrand } from '../lib/census'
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

/** Brand census: at this shop, tick the competitor brands on the shelf and type any brand not in our list. No prices here.
 *  Saves ordinary survey answers (one per brand) through the existing offline queue. */
export function BrandCensus({ reference, session, already, onSaved, onCancel }: Props) {
  const found = useMemo(() => censusVersion(reference.versions), [reference.versions])
  const brands = useMemo(() => reference.brands.filter(b => !b.is_own && b.active), [reference.brands])
  const [search, setSearch] = useState('')
  const [ticked, setTicked] = useState<string[]>([])
  const [typed, setTyped] = useState<string[]>([])
  const [typing, setTyping] = useState('')
  const [none, setNone] = useState(false)
  const [error, setError] = useState(''), [busy, setBusy] = useState(false)

  if (!found) return <section className="shelf-check"><p>The Brand census survey is not ready on this phone yet. Sync once and try again.</p><button type="button" onClick={onCancel}>Back</button></section>

  const filter = search.trim().toLowerCase()
  const shown = brands.filter(b => !filter || b.name.toLowerCase().includes(filter)).sort((a, b) => a.name.localeCompare(b.name))
  const count = ticked.length + typed.length
  const toggle = (id: string) => { setError(''); setNone(false); setTicked(t => t.includes(id) ? t.filter(x => x !== id) : [...t, id]) }
  function addTyped() {
    const name = cleanTyped([typing])[0]
    if (!name) return
    const known = matchBrand(name, brands)
    if (known) { if (!already.includes(known.id) && !ticked.includes(known.id)) toggle(known.id); setTyping(''); return }
    setNone(false); setError(''); setTyped(t => cleanTyped([...t, name])); setTyping('')
  }
  async function save() {
    if (busy) return
    setBusy(true); setError('')
    try {
      const drafts = censusDrafts(session, found!.version, found!.ids, { brandIds: ticked, typed, none })
      for (const { draft, answers } of drafts) await queueSurveyDraft(db, draft, answers)
      onSaved(drafts.length)
    } catch (failure) { setError((failure as Error).message); setBusy(false) }
  }

  return <section className="shelf-check">
    <div className="shelf-head"><strong>Brand census</strong><button type="button" className="link" disabled={busy} onClick={onCancel}>Cancel</button></div>
    <div className="form">
      <p className="muted">Tick every competitor brand you see in this shop. No prices here. Brand not in the list? Type it below.</p>
      <label>Find a brand<input value={search} onChange={e => setSearch(e.target.value)} placeholder="Type to search" /></label>
      <div className="shelf-chips">{shown.map(b => {
        const done = already.includes(b.id)
        return <button type="button" key={b.id} className="shelf-chip" disabled={done || busy} aria-pressed={done || ticked.includes(b.id)} onClick={() => toggle(b.id)}>{b.name}</button>
      })}</div>
      {!shown.length && <p className="muted">No brand matches. Type it below to add it.</p>}
      <label>Other brand (not in the list)<input value={typing} onChange={e => setTyping(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addTyped() } }} placeholder="Brand name" maxLength={60} /></label>
      <button type="button" className="shelf-chip" disabled={!typing.trim() || busy} onClick={addTyped}>Add this brand</button>
      {typed.length > 0 && <div className="shelf-chips">{typed.map(n => <button type="button" key={n} className="shelf-chip" aria-pressed="true" onClick={() => setTyped(t => t.filter(x => x !== n))}>{n} ×</button>)}</div>}
      <button type="button" className="shelf-chip" aria-pressed={none} disabled={busy || count > 0} onClick={() => { setError(''); setNone(v => !v) }}>No competitor brands here</button>
      {error && <p className="error" role="alert">{error}</p>}
      <button type="button" className="primary wide" disabled={busy || (!count && !none)} onClick={() => void save()}>{busy ? 'Saving…' : none ? 'Save census' : `Save census (${count} ${count === 1 ? 'brand' : 'brands'})`}</button>
    </div>
  </section>
}
