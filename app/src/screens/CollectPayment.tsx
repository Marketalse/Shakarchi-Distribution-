import { BackButton } from './BackButton'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { liveQuery } from 'dexie'
import { db } from '../lib/db'
import { fieldTable } from '../lib/offline'
import { supabase } from '../lib/supabase'
import { operation, soloApi, type CollectionRequest, type Operation } from '../lib/solo-api'
import { formatUsd } from '../lib/money'
import { paymentProblem } from '../lib/collect-payment'
import { invoiceRetailReference } from '../lib/retail-reference'
import { RetailTag } from './RetailTag'
import type { Outlet } from '../lib/types'

type Invoice = {
  id: string; invoice_no: number; outlet_id: string; total: string
  collected: string; outstanding: string; payment_status: string; recipient_snapshot: { name?: string } | null
}
const COLUMNS = 'id,invoice_no,outlet_id,total,collected,outstanding,payment_status,recipient_snapshot'
type Done = { amount: string; queued: boolean; note?: string }

/**
 * Field payment: record cash (or a transfer) against one invoice right from the phone.
 * The invoice is read from the database when online (the saved copy otherwise) and the payment goes through the same
 * owner-only database function the admin portal uses. Offline, it is saved on the phone and posted when you sync.
 */
export function CollectPayment({ onSaved }: { onSaved: () => void }) {
  const { invoiceId = '' } = useParams()
  const navigate = useNavigate()
  const [invoice, setInvoice] = useState<Invoice>()
  const [source, setSource] = useState<'database' | 'phone'>('database')
  const [loadError, setLoadError] = useState('')
  const [reload, setReload] = useState(0)
  const [retails, setRetails] = useState<Outlet[]>([])
  const [waiting, setWaiting] = useState<string[]>([])
  const [amount, setAmount] = useState('')
  const [method, setMethod] = useState<'cash' | 'transfer'>('cash')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState<Done | null>(null)
  const attempt = useRef<{ key: string; command: Operation<CollectionRequest> } | null>(null)

  useEffect(() => {
    const sub = liveQuery(() => db.outlets.toArray()).subscribe({ next: setRetails, error: () => setRetails([]) })
    return () => sub.unsubscribe()
  }, [])

  // Payments saved on this phone for this invoice that have not reached the database yet.
  useEffect(() => {
    const sub = liveQuery(() => db.commands.toArray()).subscribe({
      next: (rows) => setWaiting(rows
        .filter((c) => c.rpc === 'post_solo_collection' && (c.request as { order_id?: string }).order_id === invoiceId)
        .map((c) => String((c.request as { amount?: string }).amount ?? ''))),
      error: () => setWaiting([]),
    })
    return () => sub.unsubscribe()
  }, [invoiceId])

  useEffect(() => {
    let active = true
    void (async () => {
      setLoadError('')
      try {
        if (supabase && navigator.onLine) {
          const { data, error: failure } = await supabase.from('solo_invoice_balances').select(COLUMNS).eq('id', invoiceId).maybeSingle()
          if (failure) throw failure
          if (data) { if (active) { setInvoice(data as Invoice); setSource('database') } return }
        }
      } catch { /* fall back to the copy saved on the phone */ }
      const saved = (await fieldTable<Invoice>(db, 'solo_invoice_balances'))?.find((row) => row.id === invoiceId)
      if (!active) return
      if (saved) { setInvoice(saved); setSource('phone') } else setLoadError('This invoice is not available. Connect and sync, then try again.')
    })()
    return () => { active = false }
  }, [invoiceId, reload])

  async function save(event: FormEvent) {
    event.preventDefault()
    if (!invoice || !supabase || busy) return
    const problem = paymentProblem(amount, invoice.outstanding)
    if (problem) { setError(problem); return }
    setBusy(true); setError('')
    const request: CollectionRequest = {
      currency: 'USD', settlement_currency: 'USD', kind: 'receipt', method,
      order_id: invoice.id, outlet_id: invoice.outlet_id, amount: amount.trim(),
    }
    // The same details keep the same operation id, so a retry can never post the payment twice.
    const key = JSON.stringify(request)
    if (attempt.current?.key !== key) attempt.current = { key, command: operation(request) }
    try {
      await soloApi(supabase).postCollection(attempt.current.command)
      attempt.current = null
      setDone({ amount: request.amount!, queued: false })
      setReload((n) => n + 1)
      onSaved()
    } catch (failure) {
      const name = (failure as Error).name
      const code = (failure as { code?: string }).code
      if (name === 'QueuedLocally') { setDone({ amount: request.amount!, queued: true }); onSaved() }
      else if (!code) { setDone({ amount: request.amount!, queued: true, note: (failure as Error).message }); onSaved() }
      else setError((failure as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const back = '/orders?invoice=' + invoiceId
  const remaining = invoice ? Number(invoice.outstanding) : 0
  return <main className="collect-payment">
    <div className="detail-heading"><BackButton label="Back to invoice" onClick={() => navigate(back)} /></div>
    <h1>Record payment</h1>
    {loadError && <p className="error" role="alert">{loadError}</p>}
    {invoice && <section className="card">
      <p><RetailTag {...invoiceRetailReference(invoice, retails)} /></p>
      <h2>Invoice #{invoice.invoice_no} · {invoice.payment_status}</h2>
      <dl className="metrics">
        <div><dt>Total · USD</dt><dd>{formatUsd(invoice.total)}</dd></div>
        <div><dt>Collected · USD</dt><dd>{formatUsd(invoice.collected)}</dd></div>
        <div><dt>Remaining · USD</dt><dd>{formatUsd(invoice.outstanding)}</dd></div>
      </dl>
      <p className="muted">{source === 'database' ? 'Read from the database just now.' : 'From your last sync. Connect to see the latest balance.'}</p>
      {waiting.length > 0 && <p className="warn-text">Waiting to post from this phone: {waiting.map((a) => formatUsd(a)).join(', ')}. Sync before collecting again.</p>}
    </section>}
    {done ? <section className="card" role="status">
      {done.queued
        ? <><h2>Saved on this phone</h2><p>{formatUsd(done.amount)} is saved and will post to the database when you sync.{done.note ? ` (${done.note})` : ''}</p></>
        : <><h2>Payment saved</h2><p>{formatUsd(done.amount)} was recorded. The invoice has been updated in the database.</p></>}
      <Link className="button primary" to={back}>Back to invoice</Link>
    </section>
    : invoice && (remaining <= 0
      ? <p role="status">This invoice is fully paid.</p>
      : <form className="form" onSubmit={(e) => void save(e)}>
        <label>Amount collected · USD
          <div className="collection-input-row">
            <input type="number" inputMode="decimal" min="0" step="0.01" required value={amount} onChange={(e) => setAmount(e.target.value)} onFocus={(e) => e.currentTarget.select()} />
            <button type="button" className="collection-max" onClick={() => setAmount(remaining.toFixed(2))}>Full balance</button>
          </div>
        </label>
        <div className="period-toggle" role="group" aria-label="Payment method">
          {(['cash', 'transfer'] as const).map((m) => <button type="button" key={m} aria-pressed={method === m} className={method === m ? 'active' : ''} onClick={() => setMethod(m)}>{m === 'cash' ? 'Cash' : 'Transfer'}</button>)}
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save payment'}</button>
      </form>)}
  </main>
}
