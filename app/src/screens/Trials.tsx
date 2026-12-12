import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { liveQuery } from 'dexie'
import { db } from '../lib/db'
import { supabase } from '../lib/supabase'
import { fieldCatalog, type FieldProduct } from '../lib/catalog'
import { fieldTable } from '../lib/offline'
import { operation, soloApi, type Operation } from '../lib/solo-api'
import { formatUsd, rateInForce, usdCents, type FxVersion } from '../lib/money'
import { packBreakdown } from '../lib/pack'
import { CREDIT_DAYS } from '../lib/checkout'
import { baghdadDay } from '../lib/reporting'
import { toEnglishDigits } from '../lib/digits'
import { loadTrials, passable, settlePreview, type MoneyInput, type Trial } from '../lib/trials'
import { en } from '../i18n/en'
import '../trials.css'

const t = en.trials
const skuName = (p: FieldProduct) => p.flavour || p.product_line
const packs = (halfPacks: number, perBox = 0) => perBox ? packBreakdown(halfPacks / 2, perBox) : t.packs(halfPacks / 2)

/** Trials from the database (saved copy offline) plus what is still queued here; reloads whenever the queue changes. */
function useTrials(version: number) {
  const [state, setState] = useState<{ trials?: Trial[]; products: FieldProduct[]; error?: string }>({ products: [] })
  useEffect(() => {
    let active = true, run = 0
    const load = async () => {
      const current = ++run
      try {
        const products = await fieldCatalog(db, supabase).catch(() => [] as FieldProduct[])
        const trials = await loadTrials(db, supabase, new Map(products.map(p => [p.id, skuName(p)])))
        if (active && current === run) setState({ trials, products })
      } catch (e) { if (active && current === run) setState({ products: [], error: (e as Error).message }) }
    }
    const sub = liveQuery(() => db.commands.toArray()).subscribe({ next: () => void load(), error: () => void load() })
    return () => { active = false; sub.unsubscribe() }
  }, [version])
  return state
}

/** One operation id per set of details, so a retry can never post twice. Offline requests are saved and count as done. */
function useSubmit(onSaved: (queuedNote: string) => void) {
  const attempt = useRef<{ key: string; command: Operation<unknown> } | null>(null)
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [done, setDone] = useState('')
  async function submit<T>(request: T, send: (command: Operation<T>) => Promise<unknown>) {
    if (busy) return false
    setBusy(true); setError(''); setDone('')
    const key = JSON.stringify(request)
    if (attempt.current?.key !== key) attempt.current = { key, command: operation(request) }
    let note = ''
    try {
      await send(attempt.current.command as Operation<T>)
      setDone(t.saved)
    } catch (failure) {
      const { code, message } = failure as { code?: string; message: string }
      if (code) { setError(message); return false }
      note = t.queued
      setDone(note)
    } finally { setBusy(false) }
    attempt.current = null
    onSaved(note)
    return true
  }
  return { submit, busy, error, done, setError }
}

type Money = { amount: string; currency: 'USD' | 'IQD'; method: 'cash' | 'transfer' }
const noMoney: Money = { amount: '', currency: 'USD', method: 'cash' }
function MoneyFields({ label, value, onChange }: { label: string; value: Money; onChange: (value: Money) => void }) {
  return <div className="trial-money">
    <label>{label}<input inputMode="decimal" value={value.amount} placeholder="0" onChange={e => onChange({ ...value, amount: e.target.value })} /></label>
    <label>{t.currency}<select value={value.currency} onChange={e => onChange({ ...value, currency: e.target.value as Money['currency'] })}><option>USD</option><option>IQD</option></select></label>
    <label>{t.method}<select value={value.method} onChange={e => onChange({ ...value, method: e.target.value as Money['method'] })}><option value="cash">{t.cash}</option><option value="transfer">{t.transfer}</option></select></label>
  </div>
}
/** Nothing typed means no money. IQD is converted by the database at the rate in force. */
async function moneyInput(value: Money): Promise<MoneyInput | undefined> {
  const amount = toEnglishDigits(value.amount.trim())
  if (!amount) return undefined
  const cents = usdCents(amount)
  if (cents < 0n) throw Error(t.badAmount)
  if (cents === 0n) return undefined
  if (value.currency === 'USD') return { method: value.method, amount }
  const rate = rateInForce(await fieldTable<FxVersion>(db, 'fx_rate_versions') ?? [], new Date().toISOString())
  if (!rate) throw Error(t.noRate)
  return { method: value.method, settlement_currency: 'IQD', source_amount: amount, rate_version_id: rate.id }
}

function Stepper({ name, label, value, max, onChange }: { name: string; label: string; value: number; max: number; onChange: (value: number) => void }) {
  return <div className="stepper">
    <button type="button" aria-label={t.less(name)} disabled={value <= 0} onClick={() => onChange(value - 1)}>−</button>
    <output aria-label={name}>{label}</output>
    <button type="button" className="primary" aria-label={t.more(name)} disabled={value >= max} onClick={() => onChange(value + 1)}>+</button>
  </div>
}

function SettleForm({ trial, products, visitId, onSaved }: { trial: Trial; products: FieldProduct[]; visitId: string; onSaved: (queuedNote: string) => void }) {
  const [kept, setKept] = useState<Record<string, number>>({})
  const [money, setMoney] = useState<Money>(noMoney)
  const [terms, setTerms] = useState('0')
  const form = useSubmit(onSaved)
  const preview = settlePreview(trial.lines.map(l => ({ unit_price: l.unit_price, kept: kept[l.product_id] ?? 0 })), trial.deposit)

  async function settle(event: FormEvent) {
    event.preventDefault()
    if (!supabase) return
    let collect: MoneyInput | undefined
    try { collect = await moneyInput(money) } catch (e) { form.setError((e as Error).message); return }
    if (collect?.amount && usdCents(collect.amount) > usdCents(preview.due)) { form.setError(t.tooMuch); return }
    await form.submit({
      currency: 'USD' as const, trial_id: trial.id, visit_id: visitId || undefined, terms_days: Number(terms), collect,
      lines: trial.lines.map(l => ({ sku_id: l.product_id, kept: kept[l.product_id] ?? 0 })),
    }, command => soloApi(supabase!).settleTrial(command))
  }

  return <form className="trial-form" onSubmit={e => void settle(e)}>
    <p className="muted">{t.countHelp}</p>
    {trial.lines.map(line => {
      const count = kept[line.product_id] ?? 0, perBox = products.find(p => p.id === line.product_id)?.packs_per_box
      return <div className="trial-line" key={line.product_id}>
        <div><strong>{line.name}</strong><span className="muted">{t.left}: {packs(line.qty_left, perBox)} · {t.returned}: {packs(line.qty_left - count, perBox)}</span></div>
        <Stepper name={line.name} label={t.kept + ' ' + packs(count, perBox)} value={count} max={line.qty_left} onChange={value => setKept(c => ({ ...c, [line.product_id]: value }))} />
      </div>
    })}
    <dl className="metrics" aria-label={t.preview}>
      <div><dt>{t.invoiceTotal}</dt><dd>{formatUsd(preview.total)}</dd></div>
      <div><dt>{t.depositUsed}</dt><dd>{formatUsd(preview.applied)}</dd></div>
      <div><dt>{t.toCollect}</dt><dd>{formatUsd(preview.due)}</dd></div>
      <div><dt>{t.creditLeft}</dt><dd>{formatUsd(preview.credit)}</dd></div>
    </dl>
    <p className="muted">{t.previewNote}</p>
    {usdCents(preview.total) > 0n && <>
      <label>{t.terms}<select value={terms} onChange={e => setTerms(e.target.value)}><option value="0">{t.cashToday}</option>{CREDIT_DAYS.map(d => <option key={d} value={d}>{t.credit(d)}</option>)}</select></label>
      <MoneyFields label={t.collected} value={money} onChange={setMoney} />
    </>}
    <button className="primary wide" disabled={form.busy}>{form.busy ? t.saving : t.settle}</button>
    {form.error && <p className="error" role="alert">{form.error}</p>}
  </form>
}

function LeaveForm({ outletId, visitId, trials, products, onSaved }: { outletId: string; visitId: string; trials: Trial[]; products: FieldProduct[]; onSaved: () => void }) {
  const [qty, setQty] = useState<Record<string, number>>({})
  const [deposit, setDeposit] = useState<Money>(noMoney)
  const [parentId, setParentId] = useState('')
  const [search, setSearch] = useState('')
  const [names, setNames] = useState(new Map<string, string>())
  useEffect(() => { void db.outlets.toArray().then(rows => setNames(new Map(rows.map(o => [o.id, o.retail_name])))) }, [])
  const form = useSubmit(() => { setQty({}); setDeposit(noMoney); setParentId(''); onSaved() })
  const sources = trials.map(trial => ({ trial, left: passable(trials, trial) })).filter(s => s.left.size)
  const source = sources.find(s => s.trial.id === parentId)
  const cap = (id: string) => source ? source.left.get(id) ?? 0 : 200000
  const query = search.trim().toLocaleLowerCase()
  const shown = products.filter(p => cap(p.id) > 0 && (!query || [skuName(p), p.brand, p.product_line].join(' ').toLocaleLowerCase().includes(query) || qty[p.id]))
  const items = products.filter(p => qty[p.id] > 0).map(p => ({ sku_id: p.id, half_packs: qty[p.id], price: String(p.selling_price), items_per_half_pack: p.items_per_half_pack }))

  async function leave(event: FormEvent) {
    event.preventDefault()
    if (!supabase || !items.length) return
    let money: MoneyInput | undefined
    try { money = await moneyInput(deposit) } catch (e) { form.setError((e as Error).message); return }
    await form.submit({ currency: 'USD' as const, outlet_id: outletId, visit_id: visitId || undefined, parent_trial_id: source?.trial.id, deposit: money, items },
      command => soloApi(supabase!).leaveTrial(command))
  }

  return <form className="card trial-form" onSubmit={e => void leave(e)}>
    <h3>{t.leaveTitle}</h3>
    <p className="muted">{t.leaveHelp}</p>
    {sources.length > 0 && <label>{t.stockFrom}<select value={parentId} onChange={e => { setParentId(e.target.value); setQty({}) }}>
      <option value="">{t.newStock}</option>
      {sources.map(s => <option key={s.trial.id} value={s.trial.id}>{t.returnedFrom(names.get(s.trial.outlet_id) ?? '', s.trial.start_date)}</option>)}
    </select></label>}
    <label>{t.search}<input type="search" value={search} onChange={e => setSearch(e.target.value)} /></label>
    <div className="trial-products">{shown.map(p => <div className="trial-line" key={p.id}>
      <div><strong>{skuName(p)}</strong><span className="muted">{p.product_line}</span></div>
      <Stepper name={skuName(p)} label={packs(qty[p.id] ?? 0, p.packs_per_box)} value={qty[p.id] ?? 0} max={cap(p.id)} onChange={value => setQty(c => ({ ...c, [p.id]: value }))} />
    </div>)}</div>
    <MoneyFields label={t.deposit} value={deposit} onChange={setDeposit} />
    <button className="primary wide" disabled={form.busy || !items.length}>{form.busy ? t.saving : t.leave}</button>
    {form.done && <p role="status">{form.done}</p>}
    {form.error && <p className="error" role="alert">{form.error}</p>}
  </form>
}

/** The client's Trial tab: open trials to settle or cancel, then leaving new stock. */
export function TrialsPanel({ outletId, visitId, version, onSaved }: { outletId: string; visitId: string; version: number; onSaved: () => void }) {
  const [revision, setRevision] = useState(0)
  const { trials, products, error } = useTrials(version + revision)
  const [open, setOpen] = useState('')
  const [notice, setNotice] = useState('')
  const saved = (message = '') => { setOpen(''); setNotice(message); setRevision(n => n + 1); onSaved() }
  const cancel = useSubmit(note => saved(note || t.cancelled))
  if (error) return <p className="error" role="alert">{error}</p>
  if (!trials) return <p role="status">{t.loading}</p>
  const mine = trials.filter(trial => trial.outlet_id === outletId && trial.status === 'open')
  const today = baghdadDay(new Date())
  return <div className="trials">
    {notice && <p role="status">{notice}</p>}
    {mine.map(trial => <section className="card trial" key={trial.id}>
      <div className="trial-head"><strong>{t.leftOn(trial.start_date)}</strong><span className={trial.due_date <= today ? 'trial-due' : 'muted'}>{t.dueOn(trial.due_date)}</span></div>
      <p>{trial.lines.map(l => `${l.name} · ${packs(l.qty_left, products.find(p => p.id === l.product_id)?.packs_per_box)}`).join(', ')}</p>
      {usdCents(trial.deposit) > 0n && <p>{t.depositHeld}: {formatUsd(trial.deposit)}</p>}
      {trial.pending && <p className="muted">{t.waiting}</p>}
      <div className="trial-actions">
        <button type="button" className="primary" onClick={() => setOpen(open === trial.id ? '' : trial.id)}>{open === trial.id ? t.close : t.count}</button>
        <button type="button" disabled={cancel.busy} onClick={() => { if (supabase && window.confirm(t.confirmCancel)) void cancel.submit({ trial_id: trial.id }, command => soloApi(supabase!).cancelTrial(command)) }}>{t.cancel}</button>
      </div>
      {open === trial.id && <SettleForm trial={trial} products={products} visitId={visitId} onSaved={note => saved(note || t.settled)} />}
    </section>)}
    {cancel.error && <p className="error" role="alert">{cancel.error}</p>}
    <LeaveForm outletId={outletId} visitId={visitId} trials={trials} products={products} onSaved={() => saved()} />
  </div>
}

/** Home card: open trials due today or overdue. */
export function TrialsDue({ version }: { version: number }) {
  const { trials } = useTrials(version)
  const [names, setNames] = useState(new Map<string, string>())
  useEffect(() => { void db.outlets.toArray().then(rows => setNames(new Map(rows.map(o => [o.id, o.retail_name])))) }, [version])
  const today = baghdadDay(new Date())
  const due = trials?.filter(trial => trial.status === 'open' && trial.due_date <= today) ?? []
  if (!due.length) return null
  return <section className="card trials-home"><h2>{t.dueTitle}</h2>
    <ul>{due.map(trial => <li key={trial.id}><Link to={'/retails/' + trial.outlet_id}>{names.get(trial.outlet_id) ?? t.client}</Link><span>{t.dueOn(trial.due_date)}</span></li>)}</ul>
  </section>
}
