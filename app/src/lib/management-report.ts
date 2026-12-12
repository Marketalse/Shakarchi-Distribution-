import { isCreditMovement } from './reporting'
import { usdAmount, usdCents } from './money'
import { reportingWindow, inReportingWindow, type ReportingPeriod } from './operational-report'

type Inv = { id: string; outlet_id: string; created_at: string; total: string | number; collected: string | number; outstanding: string | number }
type Cash = { id: string; order_id: string | null; amount: string | number }
type Client = { id: string; province?: string | null; created_at?: string | null; archived_at?: string | null }

const unique = (rows: { id: string }[], kind: string) => {
  if (new Set(rows.map(r => r.id)).size !== rows.length) throw Error(`Duplicate ${kind} rows. Refresh before using these figures.`)
}
const half = (cents: bigint, n: bigint) => (cents * 2n + n) / (2n * n) // round half up, positive values

/**
 * Management figures, all USD. Sales cohort = invoices issued in the period (Baghdad days).
 * Unpaid-without-payment and unallocated cash are current, all-time snapshots.
 * Anything that cannot be known is null (shown as unavailable), never zero.
 */
export function managementReport(data: { clients: Client[]; invoices: Inv[]; cash: Cash[] }, period: ReportingPeriod, at: Date) {
  unique(data.clients, 'client'); unique(data.invoices, 'invoice'); unique(data.cash, 'payment')
  const range = reportingWindow(period, at)
  const clients = new Map(data.clients.map(c => [c.id, c]))
  const ids = new Set(data.invoices.map(i => i.id))
  const sold = data.invoices.filter(i => inReportingWindow(i.created_at, range))
  const soldCents = sold.reduce((s, i) => s + usdCents(i.total), 0n)

  const hasDates = data.clients.every(c => c.created_at)
  const newClients = hasDates ? data.clients.filter(c => !c.archived_at && inReportingWindow(c.created_at!, range)).length : null

  const untouched = data.invoices.filter(i => usdCents(i.outstanding) > 0n && usdCents(i.collected) <= 0n)
  const loose = data.cash.filter(p => !isCreditMovement(p) && (!p.order_id || !ids.has(p.order_id)))

  const areas = new Map<string, { invoices: number; cents: bigint }>()
  for (const i of sold) {
    const area = clients.get(i.outlet_id)?.province?.trim() || 'No area recorded'
    const row = areas.get(area) ?? { invoices: 0, cents: 0n }
    row.invoices++; row.cents += usdCents(i.total); areas.set(area, row)
  }
  return {
    invoices: sold.length,
    averageOrder: sold.length ? usdAmount(half(soldCents, BigInt(sold.length))) : null,
    newClients,
    unpaidUntouched: { count: untouched.length, amount: usdAmount(untouched.reduce((s, i) => s + usdCents(i.outstanding), 0n)) },
    unallocated: { count: loose.length, amount: usdAmount(loose.reduce((s, p) => s + usdCents(p.amount), 0n)) },
    byArea: [...areas].map(([area, r]) => ({
      area, invoices: r.invoices, sales: usdAmount(r.cents),
      share: soldCents > 0n ? Number(r.cents * 1000n / soldCents) / 10 : null, // % to one decimal, rounded down
    })).sort((a, b) => (usdCents(b.sales) > usdCents(a.sales) ? 1 : usdCents(b.sales) < usdCents(a.sales) ? -1 : a.area.localeCompare(b.area))),
  }
}
