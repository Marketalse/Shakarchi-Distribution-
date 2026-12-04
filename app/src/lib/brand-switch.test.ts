import { describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { setBrandActive } from './brand-switch'

/** Records every call so the order and filters can be checked. */
function fake(opts: { fail?: string; left?: number } = {}) {
  const log: string[] = []
  const builder = (table: string, patch?: object) => {
    const parts = [table + (patch ? ' ' + JSON.stringify(patch) : '')]
    const b: any = {
      eq: (c: string, v: unknown) => (parts.push(`${c}=${v}`), b),
      not: (c: string) => (parts.push(`${c} not null`), b),
      then: (ok: (r: unknown) => void) => { log.push(parts.join(' ')); ok({ error: opts.fail && table === opts.fail ? { message: 'blocked' } : null, count: opts.left ?? 0 }) },
    }
    return b
  }
  const client = { from: (t: string) => ({ update: (p: object) => builder(t, p), select: () => builder(t + ' count') }) }
  return { client: client as unknown as SupabaseClient, log }
}

describe('setBrandActive', () => {
  it('turns on: brand first, then only priced products of our own brand, and counts those left off', async () => {
    const { client, log } = fake({ left: 2 })
    expect(await setBrandActive(client, { id: 'b', is_own: true }, true)).toEqual({ stillOff: 2 })
    expect(log).toEqual(['survey_brands {"active":true} id=b', 'products {"active":true} brand_id=b selling_price not null', 'products count brand_id=b active=false'])
  })
  it('turns on a competitor brand without a price filter', async () => {
    const { client, log } = fake()
    await setBrandActive(client, { id: 'b', is_own: false }, true)
    expect(log[1]).toBe('products {"active":true} brand_id=b')
  })
  it('turns off: products first, then the brand', async () => {
    const { client, log } = fake()
    expect(await setBrandActive(client, { id: 'b', is_own: true }, false)).toEqual({ stillOff: 0 })
    expect(log).toEqual(['products {"active":false} brand_id=b', 'survey_brands {"active":false} id=b'])
  })
  it('stops and reports when the database refuses a step', async () => {
    const { client, log } = fake({ fail: 'products' })
    await expect(setBrandActive(client, { id: 'b', is_own: true }, false)).rejects.toThrow('blocked')
    expect(log).toHaveLength(1)
  })
})
