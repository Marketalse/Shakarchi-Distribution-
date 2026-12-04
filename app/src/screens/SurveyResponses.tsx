import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { downloadCsv } from '../lib/csv'
import { answerRows, filterRuns, NO_FILTERS, type FlatQuestion, type RunFilters, type RunRow } from '../lib/survey-responses'

type Version = { id: string; template_id: string | null; version_no: number | null; title: string; questions: FlatQuestion[] }
type Template = { id: string; title: string }
type Named = { id: string; name: string }

const when = (iso: string) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Baghdad', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso))

/** Read-only list and detail of submitted survey responses, shown as they were submitted with the survey version used. */
export function SurveyResponses({ templates }: { templates: Template[] }) {
  const [runs, setRuns] = useState<RunRow[]>([])
  const [versions, setVersions] = useState<Version[]>([])
  const [outlets, setOutlets] = useState<Named[]>([])
  const [brands, setBrands] = useState<Named[]>([])
  const [products, setProducts] = useState<Named[]>([])
  const [filters, setFilters] = useState<RunFilters>(NO_FILTERS)
  const [openId, setOpenId] = useState('')
  const [photoUrl, setPhotoUrl] = useState('')
  const [error, setError] = useState('')
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    let active = true
    void (async () => {
      if (!supabase) { setError('Connect to load responses.'); return }
      const cols = 'id,version_id,outlet_id,brand_id,product_id,answers,created_at,created_by,status'
      let r: { data: unknown; error: { message: string } | null } = await supabase.from('survey_runs').select(cols + ',photo_path').order('created_at', { ascending: false }).limit(500)
      // Until migration 022 is applied the photo column does not exist: show the responses without photos instead of failing.
      if (r.error && /photo_path/.test(r.error.message)) r = await supabase.from('survey_runs').select(cols).order('created_at', { ascending: false }).limit(500)
      if (r.error) { if (active) setError(r.error.message); return }
      const rows = r.data as unknown as RunRow[]
      const versionIds = [...new Set(rows.map(x => x.version_id))], productIds = [...new Set(rows.map(x => x.product_id).filter(Boolean))] as string[]
      const [v, o, b, p] = await Promise.all([
        versionIds.length ? supabase.from('survey_versions').select('id,template_id,version_no,title,questions').in('id', versionIds) : Promise.resolve({ data: [], error: null }),
        supabase.from('outlets').select('id,retail_name'),
        supabase.from('survey_brands').select('id,name'),
        productIds.length ? supabase.from('products').select('id,product_line,flavour').in('id', productIds) : Promise.resolve({ data: [], error: null }),
      ])
      const err = v.error || o.error || b.error || p.error
      if (err) { if (active) setError(err.message); return }
      if (!active) return
      setRuns(rows); setVersions(v.data as Version[])
      setOutlets((o.data as { id: string; retail_name: string }[]).map(x => ({ id: x.id, name: x.retail_name })))
      setBrands(b.data as Named[])
      setProducts((p.data as { id: string; product_line: string; flavour: string }[]).map(x => ({ id: x.id, name: x.product_line + ' · ' + x.flavour })))
      setLoaded(true)
    })()
    return () => { active = false }
  }, [])

  const version = (id: string) => versions.find(v => v.id === id)
  const name = (list: Named[], id: string | null) => (id ? list.find(x => x.id === id)?.name ?? '—' : '—')
  const shown = useMemo(() => filterRuns(runs, filters, id => version(id)?.template_id ?? null), [runs, filters, versions]) // eslint-disable-line react-hooks/exhaustive-deps
  const set = (patch: Partial<RunFilters>) => setFilters(f => ({ ...f, ...patch }))
  const open = runs.find(r => r.id === openId)
  useEffect(() => {
    setPhotoUrl('')
    const path = open?.photo_path
    if (!path || !supabase) return
    let active = true
    void supabase.storage.from('market-surveys').createSignedUrl(path, 300).then(x => { if (active && x.data) setPhotoUrl(x.data.signedUrl) })
    return () => { active = false }
  }, [open?.photo_path]) // eslint-disable-line react-hooks/exhaustive-deps
  const openVersion = open ? version(open.version_id) : undefined
  const usedOutlets = outlets.filter(o => runs.some(r => r.outlet_id === o.id))
  const usedBrands = brands.filter(b => runs.some(r => r.brand_id === b.id))
  const hasLegacy = runs.some(r => !version(r.version_id)?.template_id)

  /** Downloads the rows now shown (filters applied): one line per response, then one column per question. */
  const exportCsv = () => {
    const rows = shown.map(r => {
      const v = version(r.version_id), a = answerRows(v?.questions ?? [], r.answers)
      return { head: [when(r.created_at), name(outlets, r.outlet_id), name(brands, r.brand_id), name(products, r.product_id), v ? v.title + (v.version_no ? ' v' + v.version_no : '') : '—', r.status ?? 'submitted', r.photo_path ? 'Yes' : 'No'], a }
    })
    const labels = [...new Set(rows.flatMap(x => x.a.map(y => y.label)))]
    downloadCsv('survey-responses-' + new Date().toISOString().slice(0, 10) + '.csv', [
      ['Submitted (Baghdad)', 'Outlet', 'Competitor', 'Product', 'Survey', 'Status', 'Photo', ...labels],
      ...rows.map(x => [...x.head, ...labels.map(l => x.a.find(y => y.label === l)?.value ?? '')]),
    ])
  }

  if (error) return <p className="error" role="alert">{error}</p>
  return <div className="survey-lab-panel survey-responses">
    <div className="survey-filters">
      <label>Survey<select value={filters.templateId} onChange={e => set({ templateId: e.target.value })}><option value="">All surveys</option>
        {templates.map(t => <option key={t.id} value={t.id}>{t.title}</option>)}{hasLegacy && <option value="legacy">Older surveys</option>}</select></label>
      <label>Outlet<select value={filters.outletId} onChange={e => set({ outletId: e.target.value })}><option value="">All outlets</option>{usedOutlets.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
      <label>Competitor<select value={filters.brandId} onChange={e => set({ brandId: e.target.value })}><option value="">All competitors</option>{usedBrands.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
      <label>From<input type="date" value={filters.from} onChange={e => set({ from: e.target.value })} /></label>
      <label>To<input type="date" value={filters.to} onChange={e => set({ to: e.target.value })} /></label>
      <button type="button" onClick={() => setFilters(NO_FILTERS)}>Clear</button>
      <button type="button" disabled={!shown.length} onClick={exportCsv}>Export CSV</button>
    </div>
    <p className="admin-subtle" role="status">{loaded ? shown.length + (shown.length === 1 ? ' response' : ' responses') + (runs.length !== shown.length ? ' of ' + runs.length : '') : 'Loading responses…'}</p>
    {loaded && runs.length === 0 && <p className="admin-empty">No responses yet. They appear here after a field worker submits a survey.</p>}
    {shown.length > 0 && <div className="admin-table-scroll"><table className="admin-table">
      <thead><tr><th>Submitted</th><th>Outlet</th><th>Competitor</th><th>Product</th><th>Survey</th><th>Status</th><th>Detail</th></tr></thead>
      <tbody>{shown.map(r => { const v = version(r.version_id); return <tr key={r.id} className={r.id === openId ? 'survey-run-open' : ''}>
        <td data-label="Submitted">{when(r.created_at)}</td><td data-label="Outlet">{name(outlets, r.outlet_id)}</td><td data-label="Competitor">{name(brands, r.brand_id)}</td>
        <td data-label="Product">{name(products, r.product_id)}</td><td data-label="Survey">{v ? v.title + (v.version_no ? ' · v' + v.version_no : '') : '—'}</td>
        <td data-label="Status">{r.status ?? 'submitted'}</td>
        <td data-label="Detail"><button type="button" onClick={() => setOpenId(r.id === openId ? '' : r.id)}>{r.id === openId ? 'Close' : 'Open'}</button></td></tr> })}</tbody></table></div>}
    {open && <section className="survey-run-detail" aria-label="Response detail">
      <h3>{openVersion?.title ?? 'Survey'}{openVersion?.version_no ? ' · version ' + openVersion.version_no : ''}</h3>
      <dl>
        <div><dt>Submitted</dt><dd>{when(open.created_at)} (Baghdad time)</dd></div>
        <div><dt>Outlet</dt><dd>{name(outlets, open.outlet_id)}</dd></div>
        <div><dt>Competitor</dt><dd>{name(brands, open.brand_id)}</dd></div>
        <div><dt>Product</dt><dd>{name(products, open.product_id)}</dd></div>
        <div><dt>Submitted by</dt><dd>{open.created_by ? open.created_by.slice(0, 8) + '…' : 'not recorded (older response)'}</dd></div>
        <div><dt>Status</dt><dd>{open.status ?? 'submitted'}</dd></div>
      </dl>
      {open.photo_path && <div className="survey-run-photo">{photoUrl ? <a href={photoUrl} target="_blank" rel="noreferrer"><img src={photoUrl} alt="Shelf photo" /></a> : <p className="admin-subtle">Loading photo…</p>}</div>}
      <h4>Answers as submitted</h4>
      <dl className="survey-run-answers">{answerRows(openVersion?.questions ?? [], open.answers).map(row => <div key={row.label}><dt>{row.label}{!row.known && ' (not in this version)'}</dt><dd>{row.value}</dd></div>)}</dl>
    </section>}
  </div>
}
