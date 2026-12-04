import { describe, expect, it } from 'vitest'
import { managementReport } from './management-report'

const at = new Date('2026-12-04T09:00:00Z')
const inv = (id: string, outlet_id: string, created_at: string, total: string, collected = '0.00') =>
  ({ id, outlet_id, created_at, total, collected, outstanding: String(Math.max(Number(total) - Number(collected), 0).toFixed(2)) })
const clients = [
  { id: 'a', province: 'Erbil', created_at: '2026-12-01T08:00:00Z' },
  { id: 'b', province: 'Duhok', created_at: '2026-11-01T08:00:00Z' },
  { id: 'c', province: '', created_at: '2026-12-04T08:00:00Z' },
  { id: 'd', province: 'Erbil', created_at: '2026-12-02T08:00:00Z', archived_at: '2026-12-03T00:00:00Z' },
]

describe('managementReport', () => {
  const invoices = [
    inv('1', 'a', '2026-12-03T10:00:00Z', '100.00', '40.00'),
    inv('2', 'b', '2026-12-04T10:00:00Z', '50.01'),
    inv('3', 'c', '2026-12-04T11:00:00Z', '25.00', '25.00'),
    inv('4', 'a', '2026-11-20T10:00:00Z', '10.00'),
  ]
  const cash = [{ id: 'p1', order_id: '1', amount: '40.00' }, { id: 'p2', order_id: null, amount: '5.00' }, { id: 'p3', order_id: 'gone', amount: '-1.50' }]
  const r = managementReport({ clients, invoices, cash }, 'week', at)

  it('averages the invoices issued in the period, rounded half up, and shows unavailable for none', () => {
    expect(r.invoices).toBe(3)
    expect(r.averageOrder).toBe('58.34') // 175.01 / 3 = 58.3366..
    expect(managementReport({ clients, invoices: [], cash: [] }, 'today', at).averageOrder).toBeNull()
  })
  it('counts new, non-archived clients by Baghdad day; unavailable if a date is missing', () => {
    expect(r.newClients).toBe(2)
    expect(managementReport({ clients: [{ id: 'x' }], invoices: [], cash: [] }, 'week', at).newClients).toBeNull()
  })
  it('finds open invoices with no payment at all, over all dates', () => {
    expect(r.unpaidUntouched).toEqual({ count: 2, amount: '60.01' })
  })
  it('sums signed cash that is not tied to a known invoice', () => {
    expect(r.unallocated).toEqual({ count: 2, amount: '3.50' })
  })
  it('groups sales by client area, biggest first, with shares', () => {
    expect(r.byArea.map(a => [a.area, a.sales, a.share])).toEqual([['Erbil', '100.00', 57.1], ['Duhok', '50.01', 28.5], ['No area recorded', '25.00', 14.2]])
  })
  it('refuses duplicate rows', () => {
    expect(() => managementReport({ clients, invoices: [invoices[0], invoices[0]], cash: [] }, 'all', at)).toThrow('Duplicate invoice')
  })
})
