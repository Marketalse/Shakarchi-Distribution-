import { describe, expect, it } from 'vitest'
import { byUse, flavourUse, lastModel, priceLooksOff, recentBrands, rememberShelf, type MemoryStore } from './shelf-memory'

const fake = (): MemoryStore => { const d: Record<string, string> = {}; return { getItem: k => d[k] ?? null, setItem: (k, v) => { d[k] = v } } }

describe('shelf memory', () => {
  it('remembers last price and flavours per shop and model, recent brands and flavour use', () => {
    const s = fake()
    rememberShelf(s, 'o1', 'b1', [{ model: 'PULSE', price: 5.5, ticked: ['p1', 'p2'] }])
    rememberShelf(s, 'o1', 'b2', [{ model: 'AIR', price: 4, ticked: ['p9'] }])
    rememberShelf(s, 'o2', 'b1', [{ model: 'PULSE', price: 6, ticked: ['p1'] }])
    expect(lastModel(s, 'o1', 'b1', 'PULSE')).toEqual({ price: 5.5, ticked: ['p1', 'p2'] })
    expect(lastModel(s, 'o2', 'b1', 'PULSE')?.price).toBe(6)
    expect(lastModel(s, 'o3', 'b1', 'PULSE')).toBeUndefined()
    expect(recentBrands(s)).toEqual(['b1', 'b2'])
    expect(flavourUse(s).p1).toBe(2)
  })
  it('survives broken storage', () => {
    const bad: MemoryStore = { getItem: () => '{oops', setItem: () => { throw Error('full') } }
    expect(recentBrands(bad)).toEqual([])
    expect(() => rememberShelf(bad, 'o', 'b', [])).not.toThrow()
  })
  it('flags a price far from the last one, only when there is a last price', () => {
    expect(priceLooksOff(55, 5.5)).toBe(true)
    expect(priceLooksOff(2, 5.5)).toBe(true)
    expect(priceLooksOff(6, 5.5)).toBe(false)
    expect(priceLooksOff(6, undefined)).toBe(false)
  })
  it('orders by use then A to Z', () => {
    const use: Record<string, number> = { b: 3, c: 1 }
    expect(byUse(['d', 'c', 'b', 'a'], x => x, x => use[x] ?? 0)).toEqual(['b', 'c', 'a', 'd'])
  })
})
