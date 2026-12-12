import { describe, expect, it } from 'vitest'
import { mergeTrials, passable, settlePreview, type TrialRows } from './trials'
import type { PendingCommand } from './commands'

const empty: TrialRows = { trials: [], trial_lines: [], payments: [] }
const command = (id: string, rpc: string, request: unknown, at = '2026-12-12T20:00:00Z'): PendingCommand =>
  ({ id, rpc, request, owner_id: 'me', queued_at: at, attempts: 0 })
const leave = command('t1', 'leave_trial', { currency: 'USD', outlet_id: 'shop', deposit: { method: 'cash', amount: '75' }, items: [{ sku_id: 'p', half_packs: 15, price: '10', items_per_half_pack: 1 }] })

describe('settlement preview', () => {
  it.each([
    ['0', '0.00', '100.00', '0.00'],
    ['75', '75.00', '25.00', '0.00'],
    ['150', '100.00', '0.00', '50.00'],
  ])('deposit %s', (deposit, applied, due, credit) => {
    expect(settlePreview([{ unit_price: '10.00', kept: 10 }], deposit)).toEqual({ total: '100.00', applied, due, credit })
  })
})

describe('trials saved on the phone', () => {
  it('shows a trial left offline, due four days after the Baghdad date', () => {
    const [trial] = mergeTrials(empty, [leave], new Map([['p', 'Mint']]))
    expect(trial).toMatchObject({ id: 't1', status: 'open', start_date: '2026-12-12', due_date: '2026-12-16', deposit: '75', pending: true })
    expect(trial.lines).toEqual([{ product_id: 'p', name: 'Mint', qty_left: 15, unit_price: '10.00', returned: 0 }])
  })
  it('does not repeat a trial the database already has', () => {
    const rows = { ...empty, trials: [{ id: 't1', outlet_id: 'shop', status: 'open' as const, start_date: '2026-12-12', due_date: '2026-12-16', parent_trial_id: null }] }
    expect(mergeTrials(rows, [leave], new Map())).toHaveLength(1)
  })
  it('settles offline and offers only the returned stock to pass on', () => {
    const settle = command('s1', 'settle_trial', { trial_id: 't1', lines: [{ sku_id: 'p', kept: 10 }] }, '2026-12-12T21:00:00Z')
    const child = command('t2', 'leave_trial', { currency: 'USD', outlet_id: 'other', parent_trial_id: 't1', items: [{ sku_id: 'p', half_packs: 2, price: '10', items_per_half_pack: 1 }] }, '2026-12-12T22:00:00Z')
    const trials = mergeTrials(empty, [child, settle, leave], new Map())
    const parent = trials.find(t => t.id === 't1')!
    expect(parent.status).toBe('settled')
    expect(passable(trials, parent)).toEqual(new Map([['p', 3]]))
  })
  it('ignores a request the database refused', () => {
    expect(mergeTrials(empty, [{ ...leave, rejected: true }], new Map())).toEqual([])
  })
})
