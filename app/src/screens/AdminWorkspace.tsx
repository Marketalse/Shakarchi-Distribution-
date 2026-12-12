import {toEnglishDigits} from '../lib/digits'
import {ProductImageEditor} from './ProductImageEditor';
import {RetailTag} from './RetailTag'
import {retailReference,invoiceRetailReference,paymentRetailReference,retailReferenceText} from '../lib/retail-reference'
import {downloadCsv} from '../lib/csv'
import {ManagerHome, ManagerActivity, ManagerClientContext} from './ManagerPages';
import {managerNavigation} from '../lib/manager-workspace';
import {AdminAdvisor} from './AdminAdvisor';
import {invoiceGrossProfit} from '../lib/finance-reports';
import {watchAdminRefresh} from '../lib/admin-refresh';
import {operationalReport} from '../lib/operational-report';
import {managementReport} from '../lib/management-report';
import {catalogSales} from '../lib/catalog-report';
import {PAGE_SIZES, pageSlice, activeSwitchRequest} from '../lib/catalog-display';
import {operation, soloApi} from '../lib/solo-api';
import {AdminNotifications} from './AdminNotifications'
import {AdminAwaiting} from './AdminAwaiting';
import {AdminRefunds} from './AdminRefunds';
import {TRIALS} from '../lib/config';
import {discardRejectedCommand, DISCARDABLE_EXCLUDES, type PendingCommand} from '../lib/commands';
import {clientPaymentStatus} from '../lib/invoice-display';
import { createContext, useContext, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate, useSearchParams, useParams } from 'react-router-dom';
import { liveQuery } from 'dexie';
import { supabase } from '../lib/supabase';
import { db } from '../lib/db';
import { adminInvoiceLabel, formatAdminDate, adminSummary, loadAdminData, percentOf, withoutTestClients, type AdminData, type AdminInvoice, type AdminPeriod } from '../lib/admin-data';
import { formatUsd, sumUsd, usdCents } from '../lib/money';
import { currentReport } from '../lib/reporting';
import { AdminClients } from './AdminClients';
import { NewOutlet } from './NewOutlet';
import { Orders, OwnerProfile } from './OwnerPages';
import { OwnerAdmin } from './OwnerAdmin';
import { ServiceAreas } from './ServiceAreas';
import { SurveyBuildLab } from './SurveyBuildLab';
import '../admin.css';
import { fieldWebsite } from '../lib/app-links';
import { oneOfEach } from '../lib/sync-message';
type Workspace = {
  data: AdminData;
  /** Includes test clients. Only for finding and opening a record, never for totals. */
  allData: AdminData;
  userId: string;
  refresh: () => void;
  pending: {
    surveys: number;
    imports: number;
  };
  period: AdminPeriod;
  clock: number;
};
const WorkspaceContext = createContext<Workspace | null>(null);
const useWorkspace = () => {
  const value = useContext(WorkspaceContext);
  if (!value) throw Error('Admin workspace unavailable');
  return value;
};
const date = formatAdminDate;
const csvName = (page: string) => page + '-' + new Date().toISOString().slice(0, 10) + '.csv';
const CsvButton = ({ onClick, disabled }: { onClick: () => void; disabled: boolean }) => <button type="button" className="admin-secondary" disabled={disabled} onClick={onClick}>Export CSV</button>;
const fail = (error: unknown) => error instanceof Error ? error.message : String(error);
const descriptions: Record<string, [string, string]> = {
  advisor: ['AI advisor', 'Source-linked collection review for the owner.'],
  overview: ['Manager Home', 'Your daily focus, connected customers and field activity.'],
  activity: ['Field Activity', 'Explore confirmed visits, invoices and survey activity.'],
  reports: ['Reports', 'Reconciled sales, gross profit and field performance.'],
  clients: ['Clients', 'Manage your retail network and client profiles.'],
  awaiting: ['Awaiting invoice', 'Turn field orders into invoices.'],
  orders: ['Orders & invoices', 'Review invoices and collection balances.'],
  collections: ['Collections', 'A focused workspace for payment follow-up.'],
  refunds: ['Refunds', 'Unused credit and transfer deposits.'],
  catalog: ['Catalog', 'Your existing product and brand records.'],
  'survey-lab': ['Survey Build Lab', 'Build, preview and publish surveys, and review responses.'],
  imports: ['Bulk import', 'Add many brands, products or competitor price notes at once from a JSON file. Check the preview before applying.'],
  areas: ['Service areas', 'Manage active choices for new client capture.'],
  settings: ['Workspace settings', 'Owner profile and manual exchange rates.'],
  search: ['Search', 'Find clients, invoices and product records.']
};

export function AdminIcon({
  name
}: {
  name: string;
}) {
  const paths: Record<string, string> = {
    pin: 'M12 22s8-7 8-13a8 8 0 0 0-16 0c0 6 8 13 8 13Zm0-16a3 3 0 1 0 0 6 3 3 0 0 0 0-6',
    file: 'M5 2h10l4 4v16H5V2Zm10 0v5h4M8 11h8M8 15h8M8 19h5',
    spark: 'm12 2 3 7 7 3-7 3-3 7-3-7-7-3 7-3 3-7Z',
    home: 'M3 10 12 3l9 7v11h-7v-7h-4v7H3Z',
    shop: 'M4 10v11h16V10M3 3h18l-1 7H4L3 3Zm6 18v-7h6v7',
    cart: 'M2 3h3l3 13h11l3-10H6m3 14h1m8 0h1',
    wallet: 'M3 6h17v15H3V6Zm0 0 14-4v4m-2 6h6v5h-6z',
    box: 'm3 7 9-5 9 5v10l-9 5-9-5V7Zm0 0 9 5 9-5m-9 5v10',
    chart: 'M3 3v18h18M7 16v-5m5 5V7m5 9v-9',
    upload: 'M12 16V3m-5 5 5-5 5 5M3 15v6h18v-6',
    settings: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm0-6v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2',
    search: 'M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14Zm5 12 6 6',
    bell: 'M5 17h14l-2-3V8a5 5 0 0 0-10 0v6l-2 3Zm5 4h4',
    back: 'm14 5-7 7 7 7',
    refresh: 'M20 8a8 8 0 1 0 1 7M20 2v6h-6',
    check: 'm5 12 4 4L20 5',
    menu: 'M3 5h18M3 12h18M3 19h18'
  };
  return <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
<path d={paths[name] ?? paths.box} />
</svg>;
}
function Panel({
  title,
  action,
  children,
  className = ''
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return <section className={'admin-panel ' + className}>
<div className="admin-panel-heading">
<h2>{title}</h2>{action}</div>{children}</section>;
}
function Metric({
  label,
  value,
  detail
}: {
  label: string;
  value: ReactNode;
  detail: string;
}) {
  return <div className="admin-metric">
<span>{label}</span>
<strong>{value}</strong>
<small>{detail}</small>
</div>;
}
function Status({
  value
}: {
  value: string;
}) {
  return <span className={'admin-badge ' + (value === 'Paid' || value === 'Active' ? 'good' : value === 'Unpaid' || value === 'Inactive' ? 'attention' : 'neutral')}>{value}</span>;
}
function InvoiceTable({
  rows,
  compact = false
}: {
  rows: AdminInvoice[];
  compact?: boolean;
}) {
  const {
    data
  } = useWorkspace();
  return !rows.length ? <p className="admin-empty">No invoices match this view.</p> : <div className="admin-table-scroll">
<table className="admin-table">
<thead>
<tr>
<th>Invoice</th>
<th>Client</th>{!compact && <th>Issued</th>}<th>Total</th>{!compact && <th>Balance</th>}<th>Payment status</th>
</tr>
</thead>
<tbody>{rows.map(invoice => <tr key={invoice.id}>
<td>
<Link to={'/admin/orders?invoice=' + invoice.id}>{adminInvoiceLabel(invoice)}</Link>
</td>
<td><RetailTag {...invoiceRetailReference(invoice,data.clients)}/></td>{!compact && <td>{date(invoice.created_at)}</td>}<td>{formatUsd(invoice.total)}</td>{!compact && <td>{formatUsd(invoice.outstanding)}</td>}<td>
<Status value={invoice.payment_status} />
</td>
</tr>)}</tbody>
</table>
</div>;
}
function FieldOperations() {
 const {data,period,clock}=useWorkspace()
 let result:ReturnType<typeof operationalReport>|undefined,error=''
 try{result=operationalReport(data,period,new Date(clock))}catch(e){error=fail(e)}
 const recorded=(value:string)=>new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Baghdad',dateStyle:'medium',timeStyle:'short'}).format(new Date(value))
 return <Panel title="Confirmed field activity" action={<span className="admin-badge">Baghdad recorded dates</span>}>
 <p className="admin-subtle">Last fetched {recorded(data.loadedAt)}. Shows uploaded data only. Unsent phone drafts appear after syncing.</p>
 {error?<p role="alert" className="error">{error}</p>:result&&<>
 <div className="admin-metrics">
 <Metric label="Visits completed" value={result.completed} detail="Finished in selected period" />
 <Metric label="Stores visited" value={result.clientsVisited} detail="Distinct stores with completed stops" />
 <Metric label="Open visits" value={result.open} detail="Current unfinished stops · all dates" />
 <Metric label="Survey forms received" value={result.forms} detail="Confirmed form submissions in period" />
 <Metric label="Market observations" value={result.observations} detail="Competitor brand and price notes logged in the field. Not survey answers" />
 </div>
 <p className="admin-subtle">An order and survey at one stop count as one visit. Dates reflect when work was recorded online. Offline work may appear on its upload date.</p>
 <details><summary>Recent confirmed activity</summary>{result.activity.length?<div className="admin-table-scroll"><table className="admin-table"><thead><tr><th>Recorded · Baghdad</th><th>Client</th><th>Activity</th></tr></thead><tbody>{result.activity.map(row=><tr key={row.key}><td>{recorded(row.at)}</td><td><Link to={'/admin/clients/'+row.outlet_id}><RetailTag {...retailReference(row.outlet_id,data.clients)}/></Link></td><td>{row.kind}</td></tr>)}</tbody></table></div>:<p>No confirmed activity in this period.</p>}</details>
 </>}
 </Panel>
}
function ManagementPanel() {
 const {data,period,clock}=useWorkspace()
 let r:ReturnType<typeof managementReport>|undefined,error=''
 try{r=managementReport(data,period,new Date(clock))}catch(e){error=fail(e)}
 return <Panel title="Management view · USD" action={<span className="admin-badge">Selected invoice period</span>}>
 {error?<p role="alert" className="error">{error}</p>:r&&<>
 <div className="admin-metrics four">
 <Metric label="Average order value" value={r.averageOrder===null?'—':formatUsd(r.averageOrder)} detail={r.invoices+' invoices issued in period'} />
 <Metric label="New clients" value={r.newClients===null?'—':r.newClients} detail="Registered in period · archived excluded" />
 <Metric label="Open, nothing paid" value={r.unpaidUntouched.count} detail={formatUsd(r.unpaidUntouched.amount)+' · all dates'} />
 <Metric label="Unallocated payments" value={r.unallocated.count} detail={formatUsd(r.unallocated.amount)+' · not tied to an invoice'} />
 </div>
 <details><summary>Sales by client area</summary>{r.byArea.length?<div className="admin-table-scroll"><table className="admin-table"><thead><tr><th>Area</th><th>Invoices</th><th>Sales · USD</th><th>Share</th></tr></thead><tbody>{r.byArea.map(a=><tr key={a.area}><td>{a.area}</td><td>{a.invoices}</td><td>{formatUsd(a.sales)}</td><td>{a.share===null?'—':a.share+'%'}</td></tr>)}</tbody></table></div>:<p>No issued sales in this period.</p>}</details>
 </>}
 </Panel>
}
function GrossProfitPanel() {
 const {data,period,clock}=useWorkspace();
 let result:ReturnType<typeof invoiceGrossProfit>|undefined,error='';
 try{result=invoiceGrossProfit(data.invoices,data.invoiceLines,period,new Date(clock))}catch(e){error=fail(e)}
 const amount=(value:string|null)=>value===null?'Unavailable':formatUsd(value);
 return <Panel title="Invoice gross profit · USD" action={<span className="admin-badge">Selected invoice period</span>}>
 <p className="admin-subtle">Issued sales minus stored invoice-line costs. Gross profit excludes operating expenses and is not net profit. Customer refunds change collections, not invoice revenue.</p>
 {error?<p className="error" role="alert">{error}</p>:result&&<>
 <div className="admin-metrics four">
 <Metric label="Invoiced sales" value={formatUsd(result.total.sales)} detail="Same invoice cohort as sales above" />
 <Metric label="Recorded cost of goods" value={amount(result.total.cost)} detail="Frozen cost × stored quantity" />
 <Metric label="Gross profit" value={amount(result.total.profit)} detail="Requires complete supported cost evidence" />
 <Metric label="Gross margin" value={result.total.margin===null?'Unavailable':result.total.margin+'%'} detail="Undefined when invoiced sales are not positive" />
 </div>
 <p className="admin-subtle">Cost evidence: {result.total.lines-result.total.missing-result.total.returns} of {result.total.lines} lines. {result.total.missing} missing cost, currency or line metadata; {result.total.returns} returns needing verified cost-impact review. Missing information never becomes zero cost.</p>
 {!result.total.lines&&<p>No issued invoice lines in this period.</p>}
 <details><summary>Gross profit by product</summary><div className="admin-table-scroll"><table className="admin-table"><thead><tr><th>Brand / model</th><th>Item</th><th>Sales · USD</th><th>Cost · USD</th><th>Gross profit · USD</th><th>Margin</th></tr></thead><tbody>{result.groups.map((g,index)=><tr key={index}><td>{g.brand} / {g.line}</td><td>{g.label}</td><td>{formatUsd(g.value.sales)}</td><td>{amount(g.value.cost)}</td><td>{amount(g.value.profit)}</td><td>{g.value.margin===null?'Unavailable':g.value.margin+'%'}</td></tr>)}</tbody></table></div></details>
 <details><summary>Gross profit by client</summary><p className="admin-subtle">Product gross profit only; no delivery or overhead allocation.</p><div className="admin-table-scroll"><table className="admin-table"><thead><tr><th>Client</th><th>Sales · USD</th><th>Cost · USD</th><th>Gross profit · USD</th><th>Margin</th></tr></thead><tbody>{result.clients.map(c=><tr key={c.id}><td><Link to={'/admin/clients/'+c.id}>{data.clients.find(client=>client.id===c.id)?.retail_name||'Client unavailable'}</Link></td><td>{formatUsd(c.sales)}</td><td>{amount(c.cost)}</td><td>{amount(c.profit)}</td><td>{c.margin===null?'Unavailable':c.margin+'%'}</td></tr>)}</tbody></table></div></details>
 </>}
 </Panel>
}
function ManagerLanding(){const {data,period,clock}=useWorkspace();return <ManagerHome data={data} period={period} clock={clock}/>}
function ActivityWorkspace(){const {data,period,clock}=useWorkspace();return <><FieldOperations/><ManagerActivity data={data} period={period} clock={clock}/></>}
function CustomerWorkspace(){const {allData:data,clock,refresh}=useWorkspace();return <><ManagerClientContext data={data} clock={clock}/><div className="admin-panel"><AdminClients embedded onChanged={refresh}/></div></>}
function Overview() {
  const {
      data,
      pending,
      period,
      clock
    } = useWorkspace(),
    summary = adminSummary(data, period, new Date(clock));
  const periodLabel = period === 'today' ? 'Today' : period === 'week' ? 'Last 7 days' : period === 'month' ? 'This month' : 'All recorded dates';
  let salesGroups: ReturnType<typeof catalogSales>=[],groupError='';
  try{const issued=new Set(data.invoices.filter(i=>{const d=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Baghdad',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(i.created_at));return (!summary.start || d>=summary.start)&&d<=summary.today}).map(i=>i.id));salesGroups=catalogSales(data.invoiceLines??[],issued,summary.sales)}catch(e){groupError=fail(e)}
  const max = summary.chart.reduce((v, b) => usdCents(b.total) > usdCents(v) ? b.total : v, '0.00');
  const collectionProgress = percentOf(summary.allocated, summary.invoiced);
  return <>
  <FieldOperations />
  <div className="admin-metrics four">
<Metric label="Invoiced sales · USD" value={formatUsd(summary.sales)} detail={summary.invoiceCount + ' invoices · ' + periodLabel} />
<Metric label="Net cash · USD" value={formatUsd(summary.cash)} detail={periodLabel + ' · refunds included'} />
<Metric label="Outstanding · USD" value={formatUsd(summary.report.outstanding)} detail="Current balance · all invoices" />
<Metric label="Active clients" value={summary.activeClients} detail="Current retail network" />
</div>
  {summary.report.discrepancy !== '0.00' && <p role="alert" className="error">Payment reconciliation required: {formatUsd(summary.report.discrepancy)} difference. Refresh before relying on this report.</p>}
  {summary.report.unallocatedCash !== '0.00' && <p className="warn-text">Unallocated cash {formatUsd(summary.report.unallocatedCash)} is separate from invoice collection progress.</p>}
  <ManagementPanel />
  <Panel title="Sales by brand → model → item">
<p className="admin-subtle">Issued invoice cohort · USD · original invoice descriptions</p>
{groupError ? <p role="alert">{groupError}</p> : !salesGroups.length ? <p>No issued sales in this period.</p> : [...new Set(salesGroups.map(r=>r.brand))].map(brand=><details key={brand}><summary>{brand} · {formatUsd(sumUsd(salesGroups.filter(r=>r.brand===brand).map(r=>r.total)))}</summary>{[...new Set(salesGroups.filter(r=>r.brand===brand).map(r=>r.line))].map(line=><details key={line}><summary>{line} · {formatUsd(sumUsd(salesGroups.filter(r=>r.brand===brand&&r.line===line).map(r=>r.total)))}</summary><ul>{salesGroups.filter(r=>r.brand===brand&&r.line===line).map(row=><li key={row.variant}>{row.variant}: {formatUsd(row.total)}</li>)}</ul></details>)}</details>)}
</Panel>
  <GrossProfitPanel />
  <div className="admin-grid">
<Panel title="Sales performance" action={<span className="admin-badge">{period === 'all' ? 'Last 30 days' : periodLabel}</span>}>
<p className="admin-subtle">Invoiced sales · USD · Baghdad dates</p>
<div className="admin-chart" role="img" aria-label="Daily invoiced sales in USD">{summary.chart.map((bar, index) => <div className="admin-chart-column" key={bar.day} title={bar.day + ': ' + formatUsd(bar.total)}>
<div className="admin-bar-track">
<span className={index === summary.chart.length - 1 ? 'last' : ''} style={{
                height: (usdCents(bar.total) > 0n ? Math.max(1, percentOf(bar.total, max)) : 0) + '%'
              }} />
</div>
<small>{bar.day.slice(8)}</small>
</div>)}</div>
<details className="admin-chart-values">
<summary>Daily values</summary>
<ul>{summary.chart.map(b => <li key={b.day}>{b.day}: {formatUsd(b.total)}</li>)}</ul>
</details>
</Panel>
  <Panel title="Collection progress">
<strong className="admin-big-number">{formatUsd(summary.allocated)}</strong>
<p className="admin-subtle">Collected against {formatUsd(summary.invoiced)} invoiced · all time</p>
<progress value={collectionProgress} max="100" aria-label="Allocated invoice collection progress" />
<strong className="admin-progress-caption">{collectionProgress}% of invoiced sales</strong>
<Link className="admin-secondary full" to="/admin/collections">View collections</Link>
</Panel>
</div>
  <div className="admin-grid">
<Panel title="Recent invoices" action={<Link className="admin-secondary" to="/admin/orders">View all</Link>}>
<InvoiceTable rows={[...data.invoices].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 5)} compact />
</Panel>
<Panel title="Needs attention">
<Link className="admin-attention" to="/admin/collections">
<span className="admin-count urgent">{summary.report.due.length}</span>
<span>
<strong>Payment follow-ups</strong>
<small>{formatUsd(summary.report.outstanding)} outstanding · current balance</small>
</span>
</Link>
<Link className="admin-attention" to="/admin/survey-lab">
<span className="admin-count">{pending.surveys}</span>
<span>
<strong>Admin-browser survey drafts</strong>
<small>Local to this admin browser · excludes unsynced phones</small>
</span>
</Link>
<Link className="admin-attention" to="/admin/imports">
<span className="admin-count">{pending.imports}</span>
<span>
<strong>Pending bulk imports</strong>
<small>Queued in this admin browser only</small>
</span>
</Link>
</Panel>
</div>
 </>;
}
function ClientDirectory() {
  const {
      data
    } = useWorkspace(),
    navigate = useNavigate(),
    [query, setQuery] = useState(''),
    [error, setError] = useState('');
  const balances = new Map<string, string[]>();
  const byClient = new Map<string, AdminInvoice[]>();
  data.invoices.forEach(i => { balances.set(i.outlet_id, [...(balances.get(i.outlet_id) ?? []), String(i.outstanding)]); byClient.set(i.outlet_id, [...(byClient.get(i.outlet_id) ?? []), i]) });
  const shown = data.clients.filter(c => [c.retail_name, c.area, c.province, toEnglishDigits(c.owner_phone ?? '')].some(v => v.toLowerCase().includes(toEnglishDigits(query.trim()).toLowerCase())));
  async function openClient(client: AdminData['clients'][number]) {
    try {
      const queued = await db.outbox.where('table').equals('outlets').filter(row => row.row_id === client.id).count();
      if (!queued) await db.outlets.put(client);
      navigate('/admin/clients/' + client.id);
    } catch (e) {
      setError(fail(e));
    }
  }
  return <>
<div className="admin-metrics">
<Metric label="Total clients" value={data.clients.length} detail="Saved client profiles" />
<Metric label="With open balances" value={new Set(data.invoices.filter(i => usdCents(i.outstanding) > 0n).map(i => i.outlet_id)).size} detail="Follow up from Collections" />
<Metric label="Outstanding · USD" value={formatUsd(sumUsd(data.invoices.map(i => i.outstanding)))} detail="Current invoice balances" />
</div>
<Panel title="Client directory" action={<CsvButton disabled={!shown.length} onClick={() => downloadCsv(csvName('clients'), [
  ['Client', 'Province', 'Area', 'Outlet type', 'Owner', 'Phone', 'Balance USD', 'Payment status', 'Status'],
  ...shown.map(c => [c.retail_name, c.province, c.area, c.outlet_type, c.owner_name ?? '', toEnglishDigits(c.owner_phone ?? ''), String(sumUsd(balances.get(c.id) ?? [])), clientPaymentStatus(byClient.get(c.id) ?? []), c.archived_at ? 'Archived' : 'Active'])
])} />}>
<input className="admin-filter" type="search" aria-label="Search client directory" placeholder="Search clients or area" value={query} onChange={e => setQuery(e.target.value)} />{error && <p role="alert">{error}</p>}<div className="admin-table-scroll">
<table className="admin-table">
<thead>
<tr>
<th>Client</th>
<th>Location</th>
<th>Outlet type</th>
<th>Balance</th>
<th>Payment status</th>
<th>Status</th>
</tr>
</thead>
<tbody>{shown.map(c => <tr key={c.id}>
<td>
<button className="admin-text-button" onClick={() => void openClient(c)}>{c.retail_name}</button>
</td>
<td>{[c.province, c.area].filter(Boolean).join(' · ')}</td>
<td>{c.outlet_type}</td>
<td>{formatUsd(sumUsd(balances.get(c.id) ?? []))}</td>
<td>
<Status value={clientPaymentStatus(byClient.get(c.id) ?? [])} />
</td>
<td>
<Status value={c.archived_at ? 'Archived' : 'Active'} />
</td>
</tr>)}</tbody>
</table>
</div>{!shown.length && <p className="admin-empty">No clients match this search.</p>}</Panel>
</>;
}
function InvoiceRegister() {
  const {
      data
    } = useWorkspace(),
    [params] = useSearchParams(),
    [query, setQuery] = useState(''),
    [status, setStatus] = useState('All');
  if (params.get('invoice')) return <Orders embedded />;
  const shown = data.invoices.filter(i => (status === 'All' || i.payment_status === status) && [adminInvoiceLabel(i), i.recipient_snapshot?.name ?? ''].some(v => v.toLowerCase().includes(query.trim().toLowerCase())));
  return <>
<div className="admin-metrics">
<Metric label="Invoiced · USD" value={formatUsd(sumUsd(data.invoices.map(i => i.total)))} detail={data.invoices.length + ' invoices · all time'} />
<Metric label="Allocated collections · USD" value={formatUsd(sumUsd(data.invoices.map(i => i.collected)))} detail="Linked to invoices · all time" />
<Metric label="Open balance · USD" value={formatUsd(sumUsd(data.invoices.map(i => i.outstanding)))} detail="Current invoice balances" />
</div>
<Panel title="Invoice register" action={<CsvButton disabled={!shown.length} onClick={() => downloadCsv(csvName('invoices'), [
  ['Invoice', 'Client', 'Issued', 'Due', 'Total USD', 'Collected USD', 'Balance USD', 'Payment status'],
  ...[...shown].sort((a, b) => b.created_at.localeCompare(a.created_at)).map(i => [adminInvoiceLabel(i), retailReferenceText(invoiceRetailReference(i, data.clients)), date(i.created_at), i.due_date ?? '', String(i.total), String(i.collected), String(i.outstanding), i.payment_status])
])} />}>
<div className="admin-toolbar">
<input type="search" aria-label="Search invoices" placeholder="Search invoices or client" value={query} onChange={e => setQuery(e.target.value)} />
<select aria-label="Payment status" value={status} onChange={e => setStatus(e.target.value)}>{['All', 'Paid', 'Partially paid', 'Unpaid'].map(s => <option key={s}>{s}</option>)}</select>
</div>
<InvoiceTable rows={[...shown].sort((a, b) => b.created_at.localeCompare(a.created_at))} />
</Panel>
</>;
}
const REQUEST_NAMES: Record<string, string> = { post_solo_collection: 'Collection, refund or correction', issue_solo_invoice: 'Invoice', issue_solo_invoice_v2: 'Invoice', update_solo_product_v2: 'Product update', import_solo_data_v2: 'Bulk import', import_solo_data: 'Bulk import', reschedule_solo_reminder: 'Reminder change', set_solo_service_area: 'Service area change' };
/** Requests the server refused stay in the queue and keep the sync warning up. Discarding clears them; nothing was written on the server. */
function RejectedRequests({ userId, onDiscarded }: { userId: string; onDiscarded: () => void }) {
  const [items, setItems] = useState<PendingCommand[]>([]);
  const [failure, setFailure] = useState('');
  useEffect(() => {
    const subscription = liveQuery(() => db.commands.where('owner_id').equals(userId).filter(c => Boolean(c.rejected) && !DISCARDABLE_EXCLUDES.includes(c.rpc)).toArray())
      .subscribe({ next: setItems, error: e => setFailure(fail(e)) });
    return () => subscription.unsubscribe();
  }, [userId]);
  async function discard(item: PendingCommand) {
    if (!window.confirm('Discard this refused request? Nothing was saved on the server. A copy stays on this device.')) return;
    try { await discardRejectedCommand(db, userId, item.id); setFailure(''); onDiscarded(); } catch (e) { setFailure(fail(e)); }
  }
  if (!items.length && !failure) return null;
  return <section className="admin-rejected" aria-label="Refused requests">
    {items.length > 0 && <><h2>Refused requests</h2><p className="admin-subtle">The server refused these, so nothing was saved. They block syncing until discarded. Redo the action if it is still needed.</p>
    <ul>{items.map(item => <li key={item.id}><span><strong>{REQUEST_NAMES[item.rpc] ?? item.rpc}</strong> · {formatAdminDate(item.queued_at)}<small>{item.last_error ?? 'Refused by the server.'}</small></span><button type="button" className="admin-secondary" onClick={() => void discard(item)}>Discard</button></li>)}</ul></>}
    {failure && <p role="alert" className="error">{failure}</p>}
  </section>;
}
function Collections() {
  const {
      data,
      refresh,
      clock
    } = useWorkspace(),
    [params] = useSearchParams();
  const report = currentReport(data.invoices, data.cash, data.reminders, new Date(clock));
  if (params.get('invoice')) return <OwnerAdmin key={params.get('invoice')} section="Collections" embedded onChanged={refresh} />;
  return <>
<div className="admin-metrics">
<Metric label="Outstanding · USD" value={formatUsd(report.outstanding)} detail="Current open balances" />
<Metric label="Net cash · USD" value={formatUsd(report.netCash)} detail="All time · signed ledger entries" />
<Metric label="Follow-ups due" value={report.due.length} detail="Scheduled payment reminders" />
<Metric label="Overdue · USD" value={formatUsd(report.overdue)} detail="Due before today · current balances" />
<Metric label="Overpayments · USD" value={formatUsd(report.overpayment)} detail="Separate from other invoice debts" />
</div>
<Panel title="Collection reminders">
<div className="admin-table-scroll">
<table className="admin-table">
<thead>
<tr>
<th>Invoice</th>
<th>Client</th>
<th>Next reminder</th>
<th>To collect</th>
<th>Action</th>
</tr>
</thead>
<tbody>{data.invoices.filter(i => usdCents(i.outstanding) > 0n).map(i => {
              const reminder = data.reminders.find(r => r.order_id === i.id);
              return <tr key={i.id}>
<td>
<Link to={'/admin/orders?invoice=' + i.id}>{adminInvoiceLabel(i)}</Link>
</td>
<td><RetailTag {...invoiceRetailReference(i,data.clients)}/></td>
<td>{reminder?.scheduled_at ? date(reminder.scheduled_at) : 'Not scheduled'}</td>
<td>{formatUsd(i.outstanding)}</td>
<td>
<Link to={'/admin/collections?invoice=' + i.id}>Open follow-up →</Link>
</td>
</tr>;
            })}</tbody>
</table>
</div>{!data.invoices.some(i => usdCents(i.outstanding) > 0n) && <p className="admin-empty">No outstanding invoices.</p>}</Panel>
<Panel title="Collection history" action={<CsvButton disabled={!data.cash.length} onClick={() => downloadCsv(csvName('payments'), [
  ['Recorded', 'Event', 'Method', 'Retail', 'Amount USD', 'Invoice', 'Note'],
  ...[...data.cash].sort((a, b) => b.collected_at.localeCompare(a.collected_at)).map(row => { const inv = data.invoices.find(i => i.id === row.order_id); return [date(row.collected_at), row.entry_type, row.method ?? '', retailReferenceText(paymentRetailReference(row, data.invoices, data.clients)), String(row.amount), inv ? adminInvoiceLabel(inv) : 'Unallocated', row.note ?? ''] })
])} />}>
<div className="admin-table-scroll">
<table className="admin-table">
<thead>
<tr>
<th>Recorded</th>
<th>Event</th>
<th>Retail</th>
<th>Amount · USD</th>
<th>Invoice</th>
</tr>
</thead>
<tbody>{[...data.cash].sort((a, b) => b.collected_at.localeCompare(a.collected_at)).map(row => <tr key={row.id}>
<td>{date(row.collected_at)}</td>
<td>{row.entry_type}</td>
<td><RetailTag {...paymentRetailReference(row,data.invoices,data.clients)}/></td>
<td>{formatUsd(row.amount)}</td>
<td>{row.order_id ? <Link to={'/admin/collections?invoice=' + row.order_id}>History & corrections</Link> : 'Unallocated'}</td>
</tr>)}</tbody>
</table>
</div>{!data.cash.length && <p className="admin-empty">No cash entries recorded.</p>}</Panel>
</>;
}
function Search() {
  const {
      allData: data
    } = useWorkspace(),
    [params] = useSearchParams(),
    q = (params.get('q') ?? '').trim().toLowerCase();
  const clients = q ? data.clients.filter(c => [c.retail_name, c.area, c.province].some(v => v.toLowerCase().includes(q))) : [];
  const invoices = q ? data.invoices.filter(i => [adminInvoiceLabel(i), i.recipient_snapshot?.name ?? ''].some(v => v.toLowerCase().includes(q))) : [];
  const products = q ? data.products.filter(p => [p.flavour, p.product_line, p.brand ?? '', p.sku ?? ''].some(v => v.toLowerCase().includes(q))) : [];
  return <>
<Panel title="Clients">{clients.map(c => <Link className="admin-search-result" key={c.id} to={'/admin/clients/' + c.id}>{c.retail_name}<small>{c.area}</small>
</Link>)}{!clients.length && <p>No matching clients.</p>}</Panel>
<Panel title="Invoices">
<InvoiceTable rows={invoices} />
</Panel>
<Panel title="Product records">{products.map(p => <Link className="admin-search-result" key={p.id} to="/admin/catalog">
<span>{p.flavour || p.product_line}</span>
<small>{p.brand} · {p.product_line}</small>
</Link>)}{!products.length && <p>No matching product records.</p>}</Panel>
</>;
}
function Catalog() {
  const {
      data,
      refresh
    } = useWorkspace(),
    [params] = useSearchParams(),
    [query, setQuery] = useState(''),
    [brand, setBrand] = useState('All'),
    [page, setPage] = useState(1),
    [pageSize, setPageSize] = useState<(typeof PAGE_SIZES)[number]>(100),
    [switching, setSwitching] = useState(''),
    [switchError, setSwitchError] = useState('');
  async function setActive(p: (typeof data.products)[number]) {
    if (switching) return;
    setSwitching(p.id); setSwitchError('');
    try {
      if (!supabase) throw Error('Database connection unavailable.');
      const reason = window.prompt('Reason for turning ' + (p.flavour || p.product_line) + (p.active ? ' off' : ' on') + '?')?.trim();
      if (!reason || reason.length < 3) { setSwitching(''); return; }
      await soloApi(supabase).updateProduct(operation({ ...activeSwitchRequest(p, !p.active), reason }));
      refresh();
    } catch (e) { setSwitchError((p.flavour || p.product_line) + ': ' + fail(e)); }
    finally { setSwitching(''); }
  }
  const section = params.get('section') === 'brands' ? 'Brands' : 'Products';
  if (section === 'Brands') return <>
<Link className="admin-secondary" to="/admin/catalog">Back to catalog</Link>
<OwnerAdmin section="Brands" embedded onChanged={refresh} />
</>;
  const shown = data.products.filter(p => (brand === 'All' || p.brand === brand) && [p.flavour, p.product_line].some(v => v.toLowerCase().includes(query.trim().toLowerCase())));
  const sorted = [...shown].sort((a, b) => [a.brand, a.product_line, a.flavour].join().localeCompare([b.brand, b.product_line, b.flavour].join()));
  const paged = pageSlice(sorted, page, pageSize);
  return <Panel title="Product records" action={<div className="admin-toolbar">
<Link className="admin-secondary" to="/admin/catalog?section=brands">Manage brands</Link>
<Link className="admin-primary" to="/admin/catalog/new">Add product</Link>
</div>}>
<div className="admin-toolbar">
<input type="search" aria-label="Search product records" placeholder="Search product names or lines" value={query} onChange={e => { setQuery(e.target.value); setPage(1) }} />
<select aria-label="Filter product brand" value={brand} onChange={e => { setBrand(e.target.value); setPage(1) }}>
<option>All</option>{[...new Set(data.products.map(p => p.brand).filter(Boolean))].sort().map(b => <option key={b!}>{b}</option>)}</select>
</div>
<div className="admin-table-scroll">
<table className="admin-table">
<thead>
<tr>
<th>Product</th>
<th>Brand</th>
<th>Model</th>
<th>Classification</th>
<th>Status</th>
<th>Action</th>
</tr>
</thead>
<tbody>{paged.rows.map(p => <tr key={p.id}>
<td>{p.flavour || p.product_line}</td>
<td>{p.brand || 'Unassigned'}</td>
<td>{p.product_line}</td>
<td>{p.is_own_brand ? 'Our catalog' : 'Competitor'}</td>
<td>
<button type="button" role="switch" aria-checked={p.active} aria-label={(p.active ? 'Turn off ' : 'Turn on ') + (p.flavour || p.product_line)} className="admin-switch" disabled={!!switching} onClick={() => void setActive(p)}><span /></button>
</td>
<td>
<Link className="admin-secondary" to={'/admin/catalog/edit/' + p.id}>Edit</Link>
</td>
</tr>)}</tbody>
</table>
</div>{switchError && <p role="alert" className="error">{switchError}</p>}{!shown.length ? <p className="admin-empty">No product records match this view.</p> : <nav className="admin-pager" aria-label="Catalog pages">
<p role="status">Showing {paged.from.toLocaleString('en-US')}–{paged.to.toLocaleString('en-US')} of {paged.total.toLocaleString('en-US')}</p>
<label>Rows per page <select value={pageSize} onChange={e => { setPageSize(Number(e.target.value) as (typeof PAGE_SIZES)[number]); setPage(1) }}>{PAGE_SIZES.map(size => <option key={size} value={size}>{size}</option>)}</select></label>
<div className="admin-toolbar">
<button type="button" className="admin-secondary" disabled={paged.page <= 1} onClick={() => setPage(paged.page - 1)}>Previous</button>
<span>Page {paged.page} of {paged.pages}</span>
<button type="button" className="admin-secondary" disabled={paged.page >= paged.pages} onClick={() => setPage(paged.page + 1)}>Next</button>
</div>
</nav>}</Panel>;
}
function ProductEditor() {
  const {
      productId
    } = useParams(),
    {
      refresh
    } = useWorkspace();
  return <><Panel title={productId ? 'Product record' : 'New product'}>
<OwnerAdmin key={productId || 'new'} section="Products" embedded productId={productId} editorOnly onChanged={refresh} />
</Panel>{productId&&<ProductImageEditor key={productId} productId={productId} onChanged={refresh}/>}</>;
}
function Settings() {
  const {
    userId,
    refresh
  } = useWorkspace();
  return <>
<div className="admin-settings-facts">
<span>Base currency <strong>USD ($)</strong>
</span>
<span>Timezone <strong>Asia/Baghdad</strong>
</span>
<span>Access <strong>Sole owner</strong>
</span>
</div>
<Panel title="Owner profile">
<OwnerProfile userId={userId} embedded onChanged={refresh} />
</Panel>
<Panel title="Service areas"><ServiceAreas embedded /></Panel>
<Panel title="Manual exchange rate">
<OwnerAdmin section="Exchange rate" embedded onChanged={refresh} />
</Panel>
<button className="admin-secondary" onClick={() => void supabase?.auth.signOut()}>Sign out</button>
</>;
}
export function AdminWorkspace({
  userId,
  onSync,
  syncBusy = false,
  syncError = '',
  pendingCount = 0,
  online = true
}: {
  userId: string;
  onSync: () => Promise<void>;
  syncBusy?: boolean;
  syncError?: string;
  pendingCount?: number;
  online?: boolean;
}) {
  const location = useLocation(),
    navigate = useNavigate(),
    [params] = useSearchParams();
  const [allData, setData] = useState<AdminData>(),
    [error, setError] = useState(''),
    [loading, setLoading] = useState(true),
    [revision, setRevision] = useState(0);
  const data = useMemo(() => allData && withoutTestClients(allData), [allData]);
  const [clock, setClock] = useState(Date.now);
  const [period, setPeriod] = useState<AdminPeriod>('week'),
    [query, setQuery] = useState(''),
    [name, setName] = useState('Owner admin');
  const [collapsed, setCollapsed] = useState(() => {
      try {
        return localStorage.getItem('wsd-admin-sidebar') === 'collapsed';
      } catch {
        return false;
      }
    }),
    [mobileOpen, setMobileOpen] = useState(false);
  const [pending, setPending] = useState({
    surveys: 0,
    imports: 0
  });
  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileOpen(false);
    };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, []);
  const fetching=useRef(false),fetchGeneration=useRef(0)
  const refresh = () => {
    if(fetching.current)return;
    setLoading(true);
    setRevision(v => v + 1);
  };
  useEffect(() => watchAdminRefresh(() => {
    if(fetching.current)return;
    setLoading(true);setRevision(v=>v+1);
  },setClock),[]);
  useEffect(() => {
    let active = true;
    const request=++fetchGeneration.current
    fetching.current=true;
    void (async () => {
      if (!supabase) throw Error('Database connection unavailable.');
      return loadAdminData(supabase);
    })().then(value => {
      if (active) {
        setData(value);
        setError('');
      }
    }, failure => {
      if (active) setError(fail(failure));
    }).finally(() => {
      if(request===fetchGeneration.current)fetching.current=false;
      if (active) setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [revision]);
  useEffect(() => {
    let active = true;
    void supabase?.from('profiles').select('full_name').eq('id', userId).single().then(({
      data
    }) => {
      if (active && data?.full_name) setName(data.full_name);
    });
    return () => {
      active = false;
    };
  }, [userId, revision]);
  useEffect(() => {
    const subscription = liveQuery(async () => ({
      surveys: await db.capture_drafts.where('owner_id').equals(userId).filter(d => ['queued', 'rejected'].includes(d.status) || d.status === 'editing' && Boolean(d.version_id || d.brand_id || Object.keys(d.raw_answers).length)).count(),
      imports: await db.commands.where('owner_id').equals(userId).filter(c => ['import_solo_data','import_solo_data_v2'].includes(c.rpc)).count()
    })).subscribe({
      next: setPending,
      error: failure => setError('Device queue could not be read: ' + fail(failure))
    });
    return () => subscription.unsubscribe();
  }, [userId]);
  const segment = location.pathname.split('/')[2] || 'overview';
  const heading = location.pathname.endsWith('/clients/new') ? ['New client', 'Capture store details and save its location once.'] : location.pathname.includes('/clients/') ? ['Client profile', 'Manage this client from the owner workspace.'] : location.pathname.endsWith('/surveys/new') ? ['Survey builder', 'Compose questions and publish an immutable version.'] : location.pathname.endsWith('/surveys/observations') ? ['Responses & observations', 'Review submitted field data.'] : descriptions[segment] ?? descriptions.overview;
  const initials = name.trim().split(/\s+/).map(n => n[0]).slice(0, 2).join('').toUpperCase();
  async function sync() {
    await onSync();
    refresh();
  }
  const [searchOpen, setSearchOpen] = useState(false)
  function search(e: FormEvent) {
    e.preventDefault();
    if (query.trim()) navigate('/admin/search?q=' + encodeURIComponent(query.trim()));
  }
  function collapse() {
    setCollapsed(v => {
      try {
        localStorage.setItem('wsd-admin-sidebar', v ? 'expanded' : 'collapsed');
      } catch {/* preference only */}
      return !v;
    });
  }
  return <div className={'admin-workspace' + (collapsed ? ' is-collapsed' : '') + (mobileOpen ? ' mobile-open' : '')}>
  <aside className="admin-sidebar" id="admin-sidebar">
<div className="admin-sidebar-brand">
<Link to="/admin" aria-label="Raff overview">{collapsed ? 'r.' : 'raff.'}</Link>
<button aria-label={mobileOpen ? 'Close admin menu' : collapsed ? 'Expand sidebar' : 'Collapse sidebar'} onClick={() => mobileOpen ? setMobileOpen(false) : collapse()}>
<AdminIcon name="back" />
</button>
</div>
<p className="admin-workspace-label">OWNER WORKSPACE</p>
<nav aria-label="Admin navigation">{managerNavigation.map(group => <div className="manager-nav-group" key={group.label}><p>{group.label}</p>{group.items.map(([path,label,icon])=><NavLink end={!path} key={path} to={'/admin'+(path?'/'+path:'')} title={label} onClick={()=>setMobileOpen(false)}><AdminIcon name={icon}/><span>{label}</span></NavLink>)}</div>)}</nav>
<div className="admin-sidebar-footer">
<div className="admin-sidebar-note">
<AdminIcon name="check" />
<strong>Everything in one place</strong>
<span>Sales, collections and market insights.</span>
</div>
<Link className="admin-sidebar-owner" to="/admin/settings">
<span className="admin-avatar">{initials}</span>
<span>
<strong>{name}</strong>
<small>Solo workspace</small>
</span>
</Link>
{fieldWebsite('/dashboard') && <a className="admin-field-link" href={fieldWebsite('/dashboard')}>Open field app →</a>}
</div>
</aside>
  <div className="admin-main">
<div className="admin-breadcrumb">Workspace <span>/</span> {heading[0]}</div>
<header className="admin-topbar">
<button className="admin-mobile-toggle" aria-label="Toggle admin menu" aria-expanded={mobileOpen} aria-controls="admin-sidebar" onClick={() => setMobileOpen(v => !v)}>
<AdminIcon name="menu" />
</button>
{searchOpen ? <form className="admin-search" onSubmit={e => { search(e); if (query.trim()) setSearchOpen(false) }} onKeyDown={e => { if (e.key === 'Escape') setSearchOpen(false) }} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget) && !query.trim()) setSearchOpen(false) }}>
<AdminIcon name="search" />
<input autoFocus aria-label="Search workspace" placeholder="Search clients, invoices or products" value={query} onChange={e => setQuery(e.target.value)} />
<button type="submit" aria-label="Search workspace records">Search</button>
</form> : <button type="button" className="admin-search-toggle" aria-label="Open search" aria-expanded="false" onClick={() => setSearchOpen(true)}>
<AdminIcon name="search" />
</button>}
<div className="admin-topbar-actions">{['overview','reports','activity'].includes(segment) ? <select aria-label="Workspace reporting period" value={period} onChange={e => setPeriod(e.target.value as AdminPeriod)}>
<option value="today">Today</option>
<option value="week">Last 7 days</option>
<option value="month">This month</option>
<option value="all">All time</option>
</select> : <span className="admin-today">{date(new Date(clock).toISOString())}</span>}<button className="admin-refresh" aria-label="Sync and refresh admin data" disabled={syncBusy || loading || !online} onClick={() => void sync()}>
<AdminIcon name="refresh" />
<span>{syncBusy ? 'Syncing' : !online ? 'Offline' : pendingCount ? pendingCount + ' pending' : 'Sync'}</span>
</button>
<AdminNotifications icon={<AdminIcon name="bell" />} items={data ? currentReport(data.invoices, data.cash, data.reminders, new Date(clock)).due : undefined} />
<Link className="admin-avatar" to="/admin/settings" aria-label="Owner profile">{initials}</Link>
</div>
</header>
   <div className="admin-page-heading">
<div>
<h1>{heading[0]}</h1>
<p>{heading[1]}</p>
</div>{location.pathname === '/admin/clients' && <Link className="admin-primary" to="/admin/clients/new">+ New client</Link>}{segment === 'orders' && <Link className="admin-secondary" to="/admin/clients">Choose client for a new order →</Link>}</div>
   {syncError && <p role="alert" className="error">Sync paused: {oneOfEach(syncError)}. Pending records are retained.</p>}{error && <div className="admin-error" role="alert">Could not refresh admin data: {error} <button onClick={refresh}>Retry</button>{data && <small>Showing the last successful load from {date(data.loadedAt)}.</small>}</div>}
   <RejectedRequests userId={userId} onDiscarded={() => void sync()} />{!data || !allData ? loading ? <p role="status">Loading your workspace…</p> : null : <WorkspaceContext.Provider value={{
        data,
        allData,
        userId,
        refresh,
        pending,
        period,
        clock
      }}>
<div className="admin-content" aria-busy={loading}>
<Routes>
    <Route index element={params.get('invoice') ? <Navigate replace to={'collections?invoice=' + encodeURIComponent(params.get('invoice')!)} /> : <ManagerLanding />} />
    <Route path="reports" element={<Overview/>}/>
    <Route path="activity" element={<ActivityWorkspace/>}/>
    <Route path="clients" element={<ClientDirectory />} />
<Route path="clients/new" element={<Panel title="New client">
<NewOutlet repId={userId} onSaved={() => void sync()} adminMode />
</Panel>} />
<Route path="clients/:outletId" element={<CustomerWorkspace/>}/>
    <Route path="orders" element={<InvoiceRegister />} />
<Route path="awaiting" element={<AdminAwaiting />} />
<Route path="collections" element={<Collections />} />
{TRIALS&&<Route path="refunds" element={<AdminRefunds />} />}
<Route path="advisor" element={<AdminAdvisor />} />
<Route path="catalog" element={<Catalog />} />
<Route path="catalog/new" element={<ProductEditor />} />
<Route path="catalog/edit/:productId" element={<ProductEditor />} />
    <Route path="survey-lab" element={<div className="admin-panel"><SurveyBuildLab /></div>} />
    <Route path="surveys/*" element={<Navigate replace to="/admin/survey-lab" />} />
    <Route path="imports" element={<Panel title="Bulk import from a JSON file">
<OwnerAdmin section="Imports" embedded onChanged={refresh} />
</Panel>} />
<Route path="areas" element={<div className="admin-panel"><ServiceAreas embedded/></div>} />
<Route path="settings" element={<Settings />} />
<Route path="search" element={<Search />} />
<Route path="*" element={<p>Page unavailable. <Link to="/admin">Open overview</Link>
</p>} />
   </Routes>
</div>
</WorkspaceContext.Provider>}
   {data && <footer className="admin-data-footer">USD base currency · Last loaded {new Intl.DateTimeFormat('en-GB', {
          timeZone: 'Asia/Baghdad',
          dateStyle: 'medium',
          timeStyle: 'short'
        }).format(new Date(data.loadedAt))} · Baghdad time{data !== allData && ' · Test client left out of lists and totals; use search to open it'}</footer>}
  </div>
 </div>;
}
