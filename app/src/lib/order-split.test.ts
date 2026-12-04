import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it } from 'vitest'
import { LocalDb } from './db'
import { sendCommand } from './commands'
import { ORDER_SPLIT } from './config'

const databases: LocalDb[] = []
const create = () => { const db = new LocalDb('split-' + crypto.randomUUID()); databases.push(db); return db }
afterEach(async () => { for (const db of databases.splice(0)) await db.delete() })

describe('order first, invoice later (phone)', () => {
  it('is off unless VITE_ORDER_SPLIT=true, so the old one-step flow stays', () => { expect(ORDER_SPLIT).toBe(false) })
  it('queues both steps as durable commands and replays each exactly once', async () => {
    const db = create(), order = crypto.randomUUID(), invoice = crypto.randomUUID()
    const orderReq = { contract_version: 2, currency: 'USD', outlet_id: 'o1', items: [] }
    const invoiceReq = { solo_order_id: order, terms_days: 0 }
    await expect(sendCommand(db, 'owner', 'submit_solo_order', order, orderReq, async () => { throw Error('offline') })).rejects.toThrow('offline')
    await expect(sendCommand(db, 'owner', 'invoice_solo_order', invoice, invoiceReq, async () => { throw Error('offline') })).rejects.toThrow('offline')
    expect(await db.commands.count()).toBe(2)
    const sent: string[] = []
    await sendCommand(db, 'owner', 'submit_solo_order', order, orderReq, async rpc => { sent.push(rpc); return { solo_order_id: order, order_no: 12, total: 1440 } })
    await sendCommand(db, 'owner', 'invoice_solo_order', invoice, invoiceReq, async rpc => { sent.push(rpc); return { order_id: invoice, invoice_no: 22 } })
    expect(sent).toEqual(['submit_solo_order', 'invoice_solo_order'])
    expect(await sendCommand(db, 'owner', 'submit_solo_order', order, orderReq, async () => { throw Error('must not resend') })).toEqual({ solo_order_id: order, order_no: 12, total: 1440 })
    await expect(sendCommand(db, 'owner', 'invoice_solo_order', invoice, { ...invoiceReq, terms_days: 7 }, async () => ({}))).rejects.toThrow('different details')
  })
})
