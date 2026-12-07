import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { recentFirst, isRecent, lastActivity, visitDates } from './client-list'
import { LocalDb } from './db'

const at = new Date('2026-12-07T12:00:00Z')
const shop = (id: string, created_at: string) => ({ id, retail_name: id, created_at, updated_at: '2026-12-07T00:00:00Z' })

describe('client list order', () => {
  it('puts the most recently added or visited client first', () => {
    const rows = [shop('Alpha', '2026-01-01T00:00:00Z'), shop('Bravo', '2026-12-01T00:00:00Z'), shop('Charlie', '2026-02-01T00:00:00Z')]
    const visits = new Map([['Charlie', Date.parse('2026-12-05T00:00:00Z')]])
    expect(recentFirst(rows, visits).map(r => r.id)).toEqual(['Charlie', 'Bravo', 'Alpha'])
  })
  it('sorts ties by name', () => {
    const rows = [shop('Bravo', '2026-01-01T00:00:00Z'), shop('Alpha', '2026-01-01T00:00:00Z')]
    expect(recentFirst(rows, new Map()).map(r => r.id)).toEqual(['Alpha', 'Bravo'])
  })
  it('uses the save time for a client that has not uploaded yet, never an edit time of an uploaded one', () => {
    expect(lastActivity({ id: 'new', updated_at: '2026-12-06T00:00:00Z' }, new Map())).toBe(Date.parse('2026-12-06T00:00:00Z'))
    expect(lastActivity(shop('old', '2026-01-01T00:00:00Z'), new Map())).toBe(Date.parse('2026-01-01T00:00:00Z'))
  })
  it('treats added or visited within 30 days as recent', () => {
    expect(isRecent(shop('a', '2026-11-07T12:00:00Z'), new Map(), at)).toBe(true)
    expect(isRecent(shop('b', '2026-11-07T11:59:00Z'), new Map(), at)).toBe(false)
    expect(isRecent(shop('c', '2026-01-01T00:00:00Z'), new Map([['c', Date.parse('2026-12-01T00:00:00Z')]]), at)).toBe(true)
  })
})

describe('visit dates on this phone', () => {
  it('takes the newest of server visits and finished visits, and ignores a merely opened screen', async () => {
    const db = new LocalDb('client-list-test')
    await db.local_meta.put({ key: 'field-table:me:visits', value: JSON.stringify({ at: '', rows: [{ outlet_id: 'a', checked_in_at: '2026-12-01T00:00:00Z' }] }) })
    const session = { owner_id: 'me', finish_operation_id: 'x' }
    await db.capture_sessions.bulkAdd([
      { ...session, id: '1', outlet_id: 'a', opened_at: '2026-12-03T00:00:00Z', finish_requested: true },
      { ...session, id: '2', outlet_id: 'b', opened_at: '2026-12-04T00:00:00Z' },
      { ...session, id: '3', owner_id: 'other', outlet_id: 'c', opened_at: '2026-12-04T00:00:00Z', finished_at: '2026-12-04T01:00:00Z' },
    ])
    expect([...await visitDates(db, 'me')]).toEqual([['a', Date.parse('2026-12-03T00:00:00Z')]])
  })
})
