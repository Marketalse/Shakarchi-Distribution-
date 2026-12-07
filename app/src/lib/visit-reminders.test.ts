import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { LocalDb } from './db'
import { afterVisitFinished, openReminders, queueReminder } from './visit-reminders'

const now = new Date('2026-12-07T09:00:00Z')
let db: LocalDb
let count = 0
beforeEach(() => { db = new LocalDb('visit-reminders-' + ++count) })

const visit = (id: string, extra: Record<string, unknown> = {}) => db.capture_sessions.add({
  id, owner_id: 'me', outlet_id: 'shop', opened_at: now.toISOString(), finish_operation_id: id + '-finish', finish_requested: true, ...extra,
})
const snapshot = (table: string, rows: unknown[]) => db.local_meta.put({ key: `field-table:me:${table}`, value: JSON.stringify({ rows }) })
const queued = async () => (await db.commands.toArray()).map(c => c.request)
const finish = (id: string) => afterVisitFinished(db, 'me', id, now)

describe('after a visit is finished', () => {
  it('queues one reminder 3 days ahead after the first visit with no sale', async () => {
    await visit('v1')
    expect(await finish('v1')).toEqual({ kind: 'set', outletId: 'shop', due: '2026-12-10' })
    expect(await queued()).toEqual([{ outlet_id: 'shop', action: 'create', due_date: '2026-12-10' }])
  })
  it('asks, and creates nothing, after the second visit with no sale', async () => {
    await snapshot('visits', [{ id: 's1', outlet_id: 'shop', checked_out_at: '2026-12-01T09:00:00Z', outcome: 'survey_only' }])
    await visit('v2')
    expect(await finish('v2')).toEqual({ kind: 'ask', outletId: 'shop' })
    expect(await queued()).toEqual([])
  })
  it('does not count the same visit twice once the server has it', async () => {
    await snapshot('visits', [{ id: 's1', outlet_id: 'shop', checked_out_at: now.toISOString(), outcome: 'survey_only' }])
    await visit('v1', { server_visit_id: 's1' })
    expect((await finish('v1'))?.kind).toBe('set')
  })
  it('ignores earlier visits that had a sale', async () => {
    await snapshot('visits', [{ id: 's1', outlet_id: 'shop', checked_out_at: '2026-12-01T09:00:00Z', outcome: 'order_taken' }])
    await visit('v1')
    expect((await finish('v1'))?.kind).toBe('set')
  })
  it('creates nothing when the visit had a sale', async () => {
    await visit('v1', { order_taken: true })
    expect(await finish('v1')).toBeUndefined()
    expect(await queued()).toEqual([])
  })
  it('treats an order still waiting to upload as a sale', async () => {
    await visit('v1')
    await db.commands.add({ id: 'o', owner_id: 'me', rpc: 'submit_solo_order', request: { visit_id: 'v1' }, queued_at: now.toISOString(), attempts: 0 })
    expect(await finish('v1')).toBeUndefined()
  })
  it('creates nothing for a survey finished on the same day as an order', async () => {
    await visit('order', { order_taken: true })
    await visit('survey')
    expect(await finish('survey')).toBeUndefined()
  })
  it('never creates a second open reminder', async () => {
    await visit('v1')
    await finish('v1')
    expect(await finish('v1')).toBeUndefined()
    expect(await queued()).toHaveLength(1)
  })
  it('respects an open reminder already on the server', async () => {
    await snapshot('visit_reminders', [{ outlet_id: 'shop', status: 'open', due_date: '2026-12-09' }])
    await visit('v1')
    expect(await finish('v1')).toBeUndefined()
    expect(await queued()).toEqual([])
  })
})

describe('open reminders on this phone', () => {
  const open = async () => Object.fromEntries(await openReminders(db, 'me'))
  it('applies waiting changes on top of the last sync', async () => {
    await snapshot('visit_reminders', [{ outlet_id: 'a', status: 'open', due_date: '2026-12-09' }, { outlet_id: 'b', status: 'open', due_date: '2026-12-09' }, { outlet_id: 'c', status: 'done', due_date: '2026-12-01' }])
    await queueReminder(db, 'me', 'a', 'done')
    await queueReminder(db, 'me', 'b', 'schedule', '2026-12-20')
    expect(await open()).toEqual({ b: '2026-12-20' })
  })
  it('keeps the first date when create is repeated', async () => {
    await queueReminder(db, 'me', 'a', 'create', '2026-12-10')
    await queueReminder(db, 'me', 'a', 'create', '2026-12-11')
    expect(await open()).toEqual({ a: '2026-12-10' })
  })
  it('ignores a change the server refused', async () => {
    await snapshot('visit_reminders', [{ outlet_id: 'a', status: 'open', due_date: '2026-12-09' }])
    await db.commands.add({ id: 'x', owner_id: 'me', rpc: 'set_solo_visit_reminder', request: { outlet_id: 'a', action: 'done' }, queued_at: now.toISOString(), attempts: 1, rejected: true })
    expect(await open()).toEqual({ a: '2026-12-09' })
  })
})
