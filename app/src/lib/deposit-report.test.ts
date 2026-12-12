import { expect, it } from 'vitest'
import { currentReport } from './reporting'

it('counts a deposit and its refund as cash without raising a reconciliation warning', () => {
  const report = currentReport([], [{ id: 'd', order_id: null, amount: '75.00', entry_type: 'deposit' }, { id: 'r', order_id: null, amount: '-25.00', entry_type: 'refund' }, { id: 'x', order_id: null, amount: '5.00', entry_type: 'receipt' }], [], new Date())
  expect(report.netCash).toBe('55.00')
  expect(report.unallocatedCash).toBe('5.00')
})
