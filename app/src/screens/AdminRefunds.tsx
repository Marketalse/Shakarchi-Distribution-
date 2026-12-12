import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { operation, soloApi, type Operation, type RefundRequest } from '../lib/solo-api'
import { formatUsd, rateInForce, usdCents, type FxVersion } from '../lib/money'
import { toEnglishDigits } from '../lib/digits'
import { en } from '../i18n/en'

const t = en.refunds
type Credit = { outlet_id: string; unused_credit: string; refundable_credit: string }
type Held = { id: string; outlet_id: string; amount: string; collected_at: string }
type Data = { credits: Credit[]; held: Held[]; names: Map<string, string>; rate?: FxVersion }

async function load(): Promise<Data> {
  const client = supabase!
  const ok = <T,>(r: { data: unknown; error: { message: string } | null }) => { if (r.error) throw Error(r.error.message); return r.data as T }
  // ponytail: one request each; page these if a single solo business ever passes 1,000 rows here.
  const credits = ok<Credit[]>(await client.from('v_customer_unused_credit').select('outlet_id,unused_credit,refundable_credit').gt('unused_credit', 0))
  const transfers = ok<Held[]>(await client.from('payments').select('id,outlet_id,amount,collected_at').eq('entry_type', 'deposit').eq('method', 'transfer').order('collected_at'))
  const cleared = new Set(ok<{ payment_id: string }[]>(await client.from('payment_clearances').select('payment_id')).map(r => r.payment_id))
  const held = transfers.filter(p => !cleared.has(p.id))
  const ids = [...new Set([...credits, ...held].map(r => r.outlet_id))]
  const names = ids.length ? ok<{ id: string; retail_name: string }[]>(await client.from('outlets').select('id,retail_name').in('id', ids)) : []
  const rates = ok<FxVersion[]>(await client.from('fx_rate_versions').select('id,version,exchange_rate_used,rate_timestamp,valid_until'))
  return { credits, held, names: new Map(names.map(o => [o.id, o.retail_name])), rate: rateInForce(rates, new Date().toISOString()) }
}

function RefundForm({ credit, rate, onDone }: { credit: Credit; rate?: FxVersion; onDone: (message: string) => void }) {
  const [amount, setAmount] = useState(String(credit.refundable_credit))
  const [method, setMethod] = useState<'cash' | 'transfer'>('cash')
  const [currency, setCurrency] = useState<'USD' | 'IQD'>('USD')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  // Same details keep the same operation id, so a retry can never record the refund twice.
  const attempt = useRef<{ key: string; command: Operation<RefundRequest> } | null>(null)

  async function save(event: FormEvent) {
    event.preventDefault()
    if (busy || !supabase) return
    const value = toEnglishDigits(amount.trim())
    try { if (usdCents(value) <= 0n || usdCents(value) > usdCents(credit.refundable_credit)) throw Error() }
    catch { setError(t.badAmount(formatUsd(credit.refundable_credit))); return }
    if (!note.trim()) { setError(t.needNote); return }
    if (!window.confirm(t.confirm(formatUsd(value)))) return
    setBusy(true); setError('')
    const request: RefundRequest = { currency: 'USD', outlet_id: credit.outlet_id, amount: value, method, note: note.trim(), settlement_currency: currency, rate_version_id: rate?.id }
    const key = JSON.stringify(request)
    if (attempt.current?.key !== key) attempt.current = { key, command: operation(request) }
    try {
      const result = await soloApi(supabase).createRefund(attempt.current.command)
      onDone(result.local_amount == null ? t.recorded(formatUsd(value)) : t.recordedIqd(formatUsd(value), Number(result.local_amount).toLocaleString('en-US')))
    } catch (failure) { setError((failure as Error).message) }
    finally { setBusy(false) }
  }

  return <form className="admin-refund-form" onSubmit={e => void save(e)}>
    <label>{t.amount}<input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} /></label>
    <label>{t.paidIn}<select value={currency} onChange={e => setCurrency(e.target.value as 'USD' | 'IQD')}><option>USD</option><option>IQD</option></select></label>
    <label>{t.method}<select value={method} onChange={e => setMethod(e.target.value as 'cash' | 'transfer')}><option value="cash">{t.cash}</option><option value="transfer">{t.transfer}</option></select></label>
    <label className="admin-refund-note">{t.note}<input value={note} maxLength={300} onChange={e => setNote(e.target.value)} /></label>
    <button className="primary" disabled={busy}>{busy ? t.saving : t.record}</button>
    {error && <p className="error" role="alert">{error}</p>}
  </form>
}

/** Money held for shops: what can be given back, and transfers still to clear. Recording here moves no money. */
export function AdminRefunds() {
  const [data, setData] = useState<Data>(), [error, setError] = useState(''), [notice, setNotice] = useState(''), [open, setOpen] = useState('')
  const reload = useCallback(async () => {
    if (!supabase) return
    try { setData(await load()); setError('') } catch (e) { setError((e as Error).message) }
  }, [])
  useEffect(() => { void reload() }, [reload])
  const clearOps = useRef(new Map<string, Operation<{ payment_id: string }>>())

  async function markCleared(payment: Held) {
    if (!supabase || !window.confirm(t.confirmClear(formatUsd(payment.amount)))) return
    const command = clearOps.current.get(payment.id) ?? operation({ payment_id: payment.id })
    clearOps.current.set(payment.id, command)
    try { await soloApi(supabase).markPaymentCleared(command); setNotice(t.cleared); await reload() }
    catch (e) { setError((e as Error).message) }
  }
  const name = (id: string) => <Link to={'/admin/clients/' + id}>{data?.names.get(id) ?? t.client}</Link>

  return <div className="admin-panel">
    <p className="muted">{t.intro}</p>
    {error && <p className="error" role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    <div className="admin-panel-heading"><h2>{t.dueTitle}</h2></div>
    {data && !data.credits.length && <p className="admin-empty">{t.none}</p>}
    <ul className="admin-awaiting">{data?.credits.map(credit => <li key={credit.outlet_id}>
      <div className="admin-awaiting-head"><strong>{name(credit.outlet_id)}</strong><span>{t.unused}: {formatUsd(credit.unused_credit)}</span><span>{t.canRefund}: {formatUsd(credit.refundable_credit)}</span></div>
      {usdCents(credit.refundable_credit) > 0n
        ? <button type="button" className="primary" onClick={() => setOpen(open === credit.outlet_id ? '' : credit.outlet_id)}>{open === credit.outlet_id ? t.close : t.record}</button>
        : <p className="muted">{t.heldWhy}</p>}
      {open === credit.outlet_id && <RefundForm credit={credit} rate={data.rate} onDone={message => { setOpen(''); setNotice(message); void reload() }} />}
    </li>)}</ul>
    <div className="admin-panel-heading"><h2>{t.waitingTitle}</h2></div>
    {data && !data.held.length && <p className="admin-empty">{t.noneWaiting}</p>}
    <ul className="admin-awaiting">{data?.held.map(payment => <li key={payment.id}>
      <div className="admin-awaiting-head"><strong>{name(payment.outlet_id)}</strong><span>{new Date(payment.collected_at).toLocaleDateString()}</span><span>{formatUsd(payment.amount)}</span></div>
      <button type="button" onClick={() => void markCleared(payment)}>{t.markCleared}</button>
    </li>)}</ul>
  </div>
}
