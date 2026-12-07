import type { LocalDb } from './db'
import { afterNoSale, dueDate } from './follow-up'
import { baghdadDay } from './reporting'

export const REMINDER_RPC = 'set_solo_visit_reminder'
export type ReminderAction = 'create' | 'schedule' | 'done' | 'dismiss' | 'lost'
export type FollowUp = { kind: 'set'; outletId: string; due: string } | { kind: 'ask'; outletId: string }

async function snapshot<T>(db: LocalDb, owner: string, table: string): Promise<T[]> {
  const saved = await db.local_meta.get(`field-table:${owner}:${table}`)
  return saved ? JSON.parse(saved.value).rows as T[] : []
}

/** Open next-visit date per client: the last synced reminders plus the changes still waiting on this phone. */
export async function openReminders(db: LocalDb, owner: string): Promise<Map<string, string>> {
  const open = new Map((await snapshot<{ outlet_id: string; status: string; due_date: string }>(db, owner, 'visit_reminders'))
    .filter(r => r.status === 'open').map(r => [r.outlet_id, r.due_date]))
  for (const command of await db.commands.where('owner_id').equals(owner).sortBy('queued_at')) {
    if (command.rpc !== REMINDER_RPC || command.rejected) continue
    const { outlet_id, action, due_date } = command.request as { outlet_id: string; action: ReminderAction; due_date?: string }
    if (action === 'schedule' || (action === 'create' && !open.has(outlet_id))) open.set(outlet_id, due_date!)
    else if (action !== 'create') open.delete(outlet_id)
  }
  return open
}

/** Saved on the phone; the normal sync sends it. */
export async function queueReminder(db: LocalDb, owner: string, outletId: string, action: ReminderAction, due?: string) {
  await db.commands.add({
    id: crypto.randomUUID(), owner_id: owner, rpc: REMINDER_RPC, queued_at: new Date().toISOString(), attempts: 0,
    request: { outlet_id: outletId, action, ...(due ? { due_date: due } : {}) },
  })
}

/** Call once a visit is finished. Queues the first reminder itself; returns what the rep should be shown. */
export async function afterVisitFinished(db: LocalDb, owner: string, sessionId: string, at = new Date()): Promise<FollowUp | undefined> {
  const session = await db.capture_sessions.get(sessionId)
  if (!session || session.owner_id !== owner) return
  const outletId = session.outlet_id
  const sessions = (await db.capture_sessions.where('[owner_id+outlet_id]').equals([owner, outletId]).toArray())
  const ordered = new Set((await db.commands.where('owner_id').equals(owner).toArray())
    .filter(c => /order|invoice/.test(c.rpc)).map(c => (c.request as { visit_id?: string }).visit_id))
  const sold = (s: typeof session) => Boolean(s.order_taken) || ordered.has(s.id) || (s.server_visit_id ? ordered.has(s.server_visit_id) : false)
  // A survey finished after an order on the same day belongs to a visit that sold.
  const day = baghdadDay(new Date(session.opened_at))
  const sale = sessions.some(s => sold(s) && baghdadDay(new Date(s.opened_at)) === day)
    || Boolean(await db.local_meta.get(`order-pending:${owner}:${outletId}`))
  if (sale) return

  const server = (await snapshot<{ id: string; outlet_id: string; checked_out_at?: string; outcome?: string }>(db, owner, 'visits'))
    .filter(v => v.outlet_id === outletId)
  const known = new Set(server.map(v => v.id))
  const noSaleVisits = server.filter(v => v.checked_out_at && v.outcome && v.outcome !== 'order_taken').length
    + sessions.filter(s => (s.finish_requested || s.finished_at) && !sold(s) && !(s.server_visit_id && known.has(s.server_visit_id))).length

  const next = afterNoSale({ sale, noSaleVisits, hasOpenReminder: (await openReminders(db, owner)).has(outletId) })
  if (next === 'ask') return { kind: 'ask', outletId }
  if (next !== 'create') return
  const due = dueDate(at)
  await queueReminder(db, owner, outletId, 'create', due)
  return { kind: 'set', outletId, due }
}
