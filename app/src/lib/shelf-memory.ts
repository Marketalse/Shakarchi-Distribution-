/** Shelf check memory, kept on this phone only (localStorage). Nothing is sent to the server.
 *  It remembers, per shop and model, the last price and the flavours ticked, and per phone which brands, models and flavours are used most,
 *  so the next survey starts with the likely answers in front. */
export type MemoryStore = Pick<Storage, 'getItem' | 'setItem'>
export type ModelMemory = { price: number; ticked: string[] }
type Shape = { models: Record<string, Record<string, ModelMemory>>; brands: Record<string, number>; flavours: Record<string, number>; recent: string[] }
const KEY = 'shelf-check-memory-v1'
const empty = (): Shape => ({ models: {}, brands: {}, flavours: {}, recent: [] })

function read(store: MemoryStore): Shape {
  try { const raw = store.getItem(KEY); return raw ? { ...empty(), ...JSON.parse(raw) } : empty() } catch { return empty() }
}
const write = (store: MemoryStore, m: Shape) => { try { store.setItem(KEY, JSON.stringify(m)) } catch { /* full or blocked storage: memory is optional */ } }

export const recentBrands = (store: MemoryStore): string[] => read(store).recent
export const brandUse = (store: MemoryStore): Record<string, number> => read(store).brands
export const flavourUse = (store: MemoryStore): Record<string, number> => read(store).flavours
export const lastModel = (store: MemoryStore, outletId: string, brandId: string, model: string): ModelMemory | undefined => read(store).models[outletId]?.[brandId + '|' + model]

/** Remember one saved shelf check: which brand, and per model the price and ticked flavour ids. */
export function rememberShelf(store: MemoryStore, outletId: string, brandId: string, models: { model: string; price: number; ticked: string[] }[]) {
  const m = read(store)
  m.recent = [brandId, ...m.recent.filter(b => b !== brandId)].slice(0, 5)
  m.brands[brandId] = (m.brands[brandId] ?? 0) + 1
  const shop = (m.models[outletId] ??= {})
  for (const x of models) {
    shop[brandId + '|' + x.model] = { price: x.price, ticked: x.ticked }
    for (const id of x.ticked) m.flavours[id] = (m.flavours[id] ?? 0) + 1
  }
  write(store, m)
}

/** Warn (never block) when a typed price is under half or over double the last price for this model. */
export function priceLooksOff(price: number, last: number | undefined): boolean {
  return last !== undefined && last > 0 && (price < last / 2 || price > last * 2)
}

/** Most used first, then A to Z. Items never used keep alphabetical order. */
export function byUse<T>(items: T[], name: (t: T) => string, use: (t: T) => number): T[] {
  return [...items].sort((a, b) => use(b) - use(a) || name(a).localeCompare(name(b)))
}
