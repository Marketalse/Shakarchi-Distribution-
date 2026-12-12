import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { CLIENT_FOLLOWUP, TRIALS } from '../lib/config'
import { TrialsDue } from './Trials'
import { db } from '../lib/db'
import { fieldTable, offlineOwner } from '../lib/offline'
import { invoiceSummary } from '../lib/operational-report'
import { formatUsd, rateExpiryNotice, type FxVersion } from '../lib/money'
import { baghdadDay, isTestClient } from '../lib/reporting'
import { openReminders } from '../lib/visit-reminders'
import { MobileIcon } from './MobileIcon'

type SnapshotInvoice = { created_at: string; total: string; outstanding: string; recipient_snapshot?: { name?: string } | null }
const PERIODS = [{ key: 'today', label: 'Today' }, { key: 'week', label: 'Week' }, { key: 'month', label: 'Month' }] as const

/** Field capture only. Reporting and controls belong to the admin website; the two invoice totals below only read the saved snapshot. */
export function MobileOverview({ version, canUpdateRate = false }: { version: number; canUpdateRate?: boolean }) {
  const [state, setState] = useState<{version:number; clients?:number; drafts?:number; invoices?:SnapshotInvoice[]; rates?:FxVersion[]; at?:number; error?:string}>({version})
  const [period, setPeriod] = useState<(typeof PERIODS)[number]['key']>('today')
  useEffect(() => {
    let active = true
    void Promise.all([db.outlets.count(),db.capture_drafts.filter(d => ['editing','queued','rejected'].includes(d.status)).count(),fieldTable<SnapshotInvoice>(db,'solo_invoice_balances').catch(() => undefined),fieldTable<FxVersion>(db,'fx_rate_versions').catch(() => undefined)]).then(([clients,drafts,invoices,rates]) => {
      if(active)setState({version,clients,drafts,invoices,rates,at:Date.now()})
    },error => {if(active)setState({version,error:String(error.message || error)})})
    return () => {active=false}
  },[version])
  const [visitsDue, setVisitsDue] = useState(0)
  useEffect(() => {
    if (!CLIENT_FOLLOWUP) return
    let active = true
    // Same clients as the "Visits to make" list: due today or earlier, and still on this phone.
    void Promise.all([offlineOwner(db).then(owner => openReminders(db, owner ?? '')), db.outlets.toCollection().primaryKeys()]).then(([open, ids]) => {
      const today = baghdadDay(new Date())
      if (active) setVisitsDue(ids.filter(id => (open.get(String(id)) ?? '9999') <= today).length)
    }, () => { if (active) setVisitsDue(0) })
    return () => { active = false }
  }, [version])
  const current = state.version === version
  let summary: ReturnType<typeof invoiceSummary> | undefined, summaryError = ''
  try { if (current && state.invoices && state.at) summary = invoiceSummary(state.invoices.filter(i => !isTestClient(i.recipient_snapshot?.name)), period, new Date(state.at)) } catch (e) { summaryError = e instanceof Error ? e.message : String(e) }
  const rateNotice = current && state.rates && state.at ? rateExpiryNotice(state.rates, new Date(state.at)) : undefined
  return <main className="mobile-overview">
    {rateNotice && (canUpdateRate
      ? <section className="rate-banner" role="alert"><span>{rateNotice}</span><Link to="/rate">Update rate</Link></section>
      : <section className="rate-banner" role="alert"><span>The exchange rate has expired. Ask an admin to update it.</span></section>)}
    {visitsDue > 0 && <section className="rate-banner" role="status"><span>{visitsDue} {visitsDue === 1 ? 'visit' : 'visits'} due today or overdue.</span><Link to="/?filter=followup">See visits</Link></section>}
    {TRIALS && <TrialsDue version={version} />}
    <section className="sales-hero"><p>Field workspace</p><strong>Ready for your next visit.</strong><span>Capture once. Keep moving.</span></section>
    {current && state.error && <p role="alert" className="error">{state.error}</p>}
    <div className="dashboard-actions" aria-label="Quick actions">
      <Link className="dashboard-action" to="/outlets/new"><MobileIcon name="plus" size={22}/><span>New client</span></Link>
      <Link className="dashboard-action" to="/reports"><MobileIcon name="chart" size={22}/><span>EOD summary</span></Link>
      <Link className="dashboard-action" to="/orders"><MobileIcon name="wallet" size={22}/><span>Cash collection</span></Link>
      <Link className="dashboard-action" to="/" aria-label="Survey: choose a client"><MobileIcon name="check" size={22}/><span>Survey</span></Link>
    </div>
    <section className="overview-invoices" aria-label="Invoice totals">
      <div className="period-toggle" role="group" aria-label="Period">{PERIODS.map(p => <button key={p.key} type="button" aria-pressed={period === p.key} className={period === p.key ? 'active' : ''} onClick={() => setPeriod(p.key)}>{p.label}</button>)}</div>
      <div className="overview-metrics">
        <div className="overview-metric soft"><MobileIcon name="invoice" /><span>Invoice amount</span><strong>{summary ? formatUsd(summary.amount) : '—'}</strong></div>
        <div className="overview-metric"><MobileIcon name="wallet" /><span>Unpaid invoices</span><strong>{summary ? summary.unpaid : '—'}</strong></div>
      </div>
      <p className="muted">{summaryError || (current && state.invoices ? 'From invoices saved on this phone at the last sync.' : 'Sync to load invoices.')}</p>
    </section>
    <div className="overview-metrics"><Link to="/" className="overview-metric soft"><MobileIcon name="shop" /><span>Clients on this device</span><strong>{current ? state.clients ?? '—' : '—'}</strong></Link><Link to="/" className="overview-metric"><MobileIcon name="invoice" /><span>Survey drafts on this device</span><strong>{current ? state.drafts ?? '—' : '—'}</strong></Link></div>
    <p className="muted">Use Sync to send saved work. Your submitted work appears in the manager portal.</p>
  </main>
}
