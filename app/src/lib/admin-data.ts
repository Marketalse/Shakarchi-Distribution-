import type {ProfitLine} from './finance-reports';
import {reportingWindow,inReportingWindow,type RecordedVisit} from './operational-report';
import type { SupabaseClient } from '@supabase/supabase-js';
import { baghdadDay, currentReport, isTestClient, type Balance, type CashEntry, type Reminder } from './reporting';
import { sumUsd, usdCents } from './money';
import type { Outlet } from './types';
export type AdminInvoice = Balance & {
  created_at: string;
};
export type AdminCash = CashEntry & {
  outlet_id?: string;
  collected_at: string;
  entry_type: string;
  method: string;
  note?: string | null;
};
export type AdminProduct = {
  id: string;
  sku: string | null;
  brand: string | null;
  brand_id: string | null;
  product_line: string;
  flavour: string;
  active: boolean;
  is_own_brand: boolean;
  currency: string;
  selling_price: string | null;
  cost_price?: string | null;
  items_per_half_pack?: number | null;
  packs_per_box?: number | null;
  puffs?: number | null;
  units_per_carton?: number | null;
};
export type AdminSurvey = {
  id: string;
  title: string;
  questions: {
    id: string;
    label: string;
    type: string;
    required: boolean;
  }[];
  created_at: string;
};
export type AdminRun = {
  id: string;
  version_id: string;
  outlet_id: string;
  created_at: string;
  answers: Record<string, unknown>;
};
export type AdminData = {
  clients: (Outlet & {
    archived_at?: string | null;
  })[];
  invoices: AdminInvoice[];
  cash: AdminCash[];
  reminders: Reminder[];
  products: AdminProduct[];
  surveys: AdminSurvey[];
  runs: AdminRun[];
  observations: {
    id: string;
    outlet_id: string;
    created_at: string;
    brand: string;
    kind: string;
    price: string | null;
  }[];
  visits?: RecordedVisit[];
  invoiceLines?: ProfitLine[];
  loadedAt: string;
};
export async function adminRows<T>(client: SupabaseClient, table: string, columns: string, key = 'id'): Promise<T[]> {
  const size = 500;
  const page = async (offset: number, options?: { count: 'exact' }) => {
    const { data, error, count } = await client.from(table).select(columns, options).order(key).range(offset, offset + size - 1);
    if (error) throw Error(error.message);
    return { rows: data as T[], count };
  };
  const first = await page(0, { count: 'exact' });
  // The first page says how many rows exist, so the other pages load together instead of one after another.
  const offsets: number[] = [];
  for (let offset = size; offset < (first.count ?? 0); offset += size) offsets.push(offset);
  const pages = [first, ...await Promise.all(offsets.map(offset => page(offset)))];
  // Rows added meanwhile, or no count: keep reading until a page is not full.
  while (pages[pages.length - 1].rows.length === size) pages.push(await page(pages.length * size));
  return pages.flatMap(p => p.rows);
}
export async function loadAdminData(client: SupabaseClient): Promise<AdminData> {
  const [clients, invoices, cash, reminders, products, surveys, runs, observations,visits,invoiceLines] = await Promise.all([adminRows<AdminData['clients'][number]>(client, 'outlets', '*'), adminRows<AdminInvoice>(client, 'solo_invoice_balances', 'id,invoice_no,outlet_id,total,collected,outstanding,overpayment,due_date,payment_status,recipient_snapshot,created_at'), adminRows<AdminCash>(client, 'payments', 'id,outlet_id,order_id,amount,collected_at,entry_type,method,note'), adminRows<Reminder>(client, 'collection_reminders', 'order_id,status,scheduled_at', 'order_id'), adminRows<AdminProduct>(client, 'products', 'id,sku,brand,brand_id,product_line,flavour,active,is_own_brand,currency,selling_price,cost_price,items_per_half_pack,packs_per_box,puffs,units_per_carton'), adminRows<AdminSurvey>(client, 'survey_versions', 'id,title,questions,created_at'), adminRows<AdminRun>(client, 'survey_runs', 'id,version_id,outlet_id,created_at,answers'), adminRows<AdminData['observations'][number]>(client, 'market_observations', 'id,outlet_id,created_at,brand,kind,price'),adminRows<RecordedVisit>(client,'visits','id,outlet_id,checked_in_at,checked_out_at'),adminRows<ProfitLine>(client,'order_lines','id,order_id,product_id,kind,quantity,unit_price,unit_cost,line_total,product_snapshot')]);
  currentReport(invoices, cash, reminders, new Date());
  return {
    visits,
    invoiceLines,
    clients,
    invoices,
    cash,
    reminders,
    products,
    surveys,
    runs,
    observations,
    loadedAt: new Date().toISOString()
  };
}
/** Business figures leave out test clients and everything recorded against them. Nothing is deleted. */
export function withoutTestClients(data: AdminData): AdminData {
  const outlets = new Set(data.clients.filter(c => isTestClient(c.retail_name)).map(c => c.id));
  if (!outlets.size) return data;
  const orders = new Set(data.invoices.filter(i => outlets.has(i.outlet_id)).map(i => i.id));
  const real = (row: { outlet_id: string }) => !outlets.has(row.outlet_id);
  return {
    ...data,
    clients: data.clients.filter(c => !outlets.has(c.id)),
    invoices: data.invoices.filter(real),
    cash: data.cash.filter(p => !(p.outlet_id && outlets.has(p.outlet_id)) && !(p.order_id && orders.has(p.order_id))),
    reminders: data.reminders.filter(r => !orders.has(r.order_id)),
    runs: data.runs.filter(real),
    observations: data.observations.filter(real),
    visits: data.visits?.filter(real),
    invoiceLines: data.invoiceLines?.filter(l => !orders.has(l.order_id))
  };
}
export type AdminPeriod = 'today' | 'week' | 'month' | 'all';
const shiftDay = (day: string, offset: number) => new Date(Date.parse(day + 'T12:00:00Z') + offset * 86400000).toISOString().slice(0, 10);
export function adminSummary(data: Pick<AdminData, 'clients' | 'invoices' | 'cash' | 'reminders'>, period: AdminPeriod, at: Date) {
  const range=reportingWindow(period,at),{today,start}=range
  const inPeriod=(value:string)=>inReportingWindow(value,range)
  const invoices = data.invoices.filter(i => inPeriod(i.created_at)),
    cash = data.cash.filter(i => inPeriod(i.collected_at));
  const report = currentReport(data.invoices, data.cash, data.reminders, at);
  const chartStart = start ?? shiftDay(today, -29);
  const buckets = new Map<string, string[]>();
  for (let day = chartStart; day <= today; day = shiftDay(day, 1)) buckets.set(day, []);
  for (const i of data.invoices) buckets.get(baghdadDay(new Date(i.created_at)))?.push(String(i.total));
  return {
    sales: sumUsd(invoices.map(i => i.total)),
    cash: sumUsd(cash.map(i => i.amount)),
    invoiceCount: invoices.length,
    activeClients: data.clients.filter(c => !c.archived_at).length,
    report,
    allocated: sumUsd(data.invoices.map(i => i.collected)),
    invoiced: sumUsd(data.invoices.map(i => i.total)),
    chart: [...buckets].map(([day, values]) => ({
      day,
      total: sumUsd(values)
    })),
    start,
    today
  };
}
export function percentOf(value: string, total: string) {
  const denominator = usdCents(total),
    numerator = usdCents(value);
  if (denominator <= 0n || numerator <= 0n) return 0;
  return Number((numerator >= denominator ? denominator : numerator) * 10000n / denominator) / 100;
}
export const adminInvoiceLabel = (invoice: Pick<AdminInvoice, 'invoice_no'>) => 'INV-' + String(invoice.invoice_no).padStart(4, '0');
export function formatAdminDate(value?: string | null) {
  if (!value) return 'Date unavailable';
  const at = new Date(value);
  return Number.isFinite(at.getTime()) ? new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Baghdad',
    dateStyle: 'medium'
  }).format(at) : 'Date unavailable';
}
