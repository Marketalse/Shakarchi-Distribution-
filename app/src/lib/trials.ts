import type { SupabaseClient } from '@supabase/supabase-js'
import type { LocalDb } from './db'
import type { PendingCommand } from './commands'
import { fieldTable, offlineOwner } from './offline'
import { multiplyUsd, sumUsd, usdAmount, usdCents } from './money'
import { baghdadDay } from './reporting'

/** Columns shared by the offline snapshot and the online read. */
export const TRIAL_TABLES = {
  trials: 'id,outlet_id,status,start_date,due_date,parent_trial_id',
  trial_lines: 'id,trial_id,product_id,qty_left,unit_price,qty_returned_sealed,product_snapshot',
  payments: 'id,trial_id,amount,entry_type',
}
type TrialRow = { id: string; outlet_id: string; status: 'open' | 'settled' | 'cancelled'; start_date: string; due_date: string; parent_trial_id: string | null }
type LineRow = { id: string; trial_id: string; product_id: string; qty_left: number; unit_price: string | number; qty_returned_sealed: number | null; product_snapshot: { flavour?: string; product_line?: string } | null }
type PaymentRow = { id: string; trial_id: string | null; amount: string | number; entry_type: string }
export type TrialRows = { trials: TrialRow[]; trial_lines: LineRow[]; payments: PaymentRow[] }
export type TrialLine = { product_id: string; name: string; qty_left: number; unit_price: string; returned: number }
/** pending = saved on this phone, not yet in the database. */
export type Trial = TrialRow & { lines: TrialLine[]; deposit: string; pending: boolean }
export type MoneyInput = { method: 'cash' | 'transfer'; amount?: string; settlement_currency?: 'IQD'; source_amount?: string; rate_version_id?: string }
export type LeaveRequest = {
  currency: 'USD'; outlet_id: string; visit_id?: string; parent_trial_id?: string; deposit?: MoneyInput
  items: { sku_id: string; half_packs: number; price: string; items_per_half_pack: number }[]
}
export type SettleRequest = { currency: 'USD'; trial_id: string; visit_id?: string; terms_days: number; lines: { sku_id: string; kept: number }[]; collect?: MoneyInput }

export async function allRows<T>(client: SupabaseClient, table: string, columns: string): Promise<T[]> {
  const rows: T[] = []
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await client.from(table).select(columns).order('id').range(offset, offset + 499)
    if (error) throw error
    rows.push(...(data as unknown as T[]))
    if (data.length < 500) return rows
  }
}

const day = (value: string, plus: number) => {
  const date = new Date(value + 'T00:00:00Z')
  date.setUTCDate(date.getUTCDate() + plus)
  return date.toISOString().slice(0, 10)
}

/** Server rows plus whatever is still queued on this phone, so a trial left or settled offline shows at once. Display only. */
export function mergeTrials(rows: TrialRows, commands: PendingCommand[], names: Map<string, string>): Trial[] {
  const trials = new Map<string, Trial>()
  for (const trial of rows.trials) {
    trials.set(trial.id, {
      ...trial, pending: false,
      deposit: sumUsd(rows.payments.filter(p => p.trial_id === trial.id && p.entry_type === 'deposit').map(p => p.amount)),
      lines: rows.trial_lines.filter(l => l.trial_id === trial.id).map(l => ({
        product_id: l.product_id, qty_left: l.qty_left, unit_price: String(l.unit_price), returned: l.qty_returned_sealed ?? 0,
        name: l.product_snapshot?.flavour || l.product_snapshot?.product_line || names.get(l.product_id) || 'Product',
      })),
    })
  }
  for (const command of [...commands].filter(c => !c.rejected).sort((a, b) => a.queued_at.localeCompare(b.queued_at))) {
    if (command.rpc === 'leave_trial' && !trials.has(command.id)) {
      const request = command.request as LeaveRequest
      const start = baghdadDay(new Date(command.queued_at))
      trials.set(command.id, {
        id: command.id, outlet_id: request.outlet_id, status: 'open', start_date: start, due_date: day(start, 4),
        parent_trial_id: request.parent_trial_id ?? null, pending: true,
        // A local-currency deposit has no USD figure until the database converts it.
        deposit: request.deposit?.amount ?? '0.00',
        lines: request.items.map(i => ({
          product_id: i.sku_id, qty_left: i.half_packs, unit_price: multiplyUsd(i.price, i.items_per_half_pack), returned: 0,
          name: names.get(i.sku_id) ?? 'Product',
        })),
      })
    } else if (command.rpc === 'settle_trial' || command.rpc === 'cancel_trial') {
      const request = command.request as Partial<SettleRequest> & { trial_id: string }
      const trial = trials.get(request.trial_id)
      if (!trial || trial.status !== 'open') continue
      trial.status = command.rpc === 'cancel_trial' ? 'cancelled' : 'settled'
      trial.pending = true
      for (const line of trial.lines) {
        const kept = request.lines?.find(l => l.sku_id === line.product_id)?.kept
        line.returned = command.rpc === 'cancel_trial' ? 0 : line.qty_left - (kept ?? 0)
      }
    }
  }
  return [...trials.values()].sort((a, b) => a.due_date.localeCompare(b.due_date))
}

export async function loadTrials(db: LocalDb, client: SupabaseClient | null, names = new Map<string, string>()): Promise<Trial[]> {
  const owner = await offlineOwner(db)
  let rows: TrialRows | undefined
  if (client && (typeof navigator === 'undefined' || navigator.onLine)) {
    try {
      rows = {
        trials: await allRows(client, 'trials', TRIAL_TABLES.trials),
        trial_lines: await allRows(client, 'trial_lines', TRIAL_TABLES.trial_lines),
        payments: await allRows(client, 'payments', TRIAL_TABLES.payments),
      }
    } catch { rows = undefined /* weak signal: use the saved copy */ }
  }
  rows ??= {
    trials: await fieldTable<TrialRow>(db, 'trials') ?? [],
    trial_lines: await fieldTable<LineRow>(db, 'trial_lines') ?? [],
    payments: await fieldTable<PaymentRow>(db, 'payments') ?? [],
  }
  return mergeTrials(rows, await db.commands.where('owner_id').equals(owner).toArray(), names)
}

/** Half packs of a settled trial's returned stock that no later trial has taken yet. The database enforces the same cap. */
export function passable(trials: Trial[], parent: Trial): Map<string, number> {
  const left = new Map(parent.status === 'settled' ? parent.lines.map(l => [l.product_id, l.returned]) : [])
  for (const child of trials) {
    if (child.parent_trial_id !== parent.id || child.status === 'cancelled') continue
    for (const line of child.lines) if (left.has(line.product_id)) left.set(line.product_id, left.get(line.product_id)! - line.qty_left)
  }
  for (const [product, units] of left) if (units <= 0) left.delete(product)
  return left
}

/** Labelled preview only. The database computes the real figures at settlement. */
export function settlePreview(lines: { unit_price: string; kept: number }[], deposit: string) {
  const total = usdCents(sumUsd(lines.map(l => multiplyUsd(l.unit_price, l.kept))))
  const held = usdCents(deposit)
  const applied = held < total ? held : total
  return { total: usdAmount(total), applied: usdAmount(applied), due: usdAmount(total - applied), credit: usdAmount(held - applied) }
}
