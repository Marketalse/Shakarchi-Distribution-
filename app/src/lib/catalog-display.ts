/** Classify only explicit master-data tokens, never infer a type from the brand. */
export function catalogMode(line:string){return line.match(/(?:^|[\s_-])(DTL|MTL)(?:$|[\s_-])/i)?.[1]?.toUpperCase()||''}

export const PAGE_SIZES = [100, 200] as const
/** One page of rows. The page number is clamped so a shrinking filter never lands past the end. */
export function pageSlice<T>(rows: T[], page: number, size: number) {
  const pages = Math.max(1, Math.ceil(rows.length / size))
  const current = Math.min(Math.max(1, Math.floor(page) || 1), pages)
  const start = (current - 1) * size
  return { rows: rows.slice(start, start + size), page: current, pages, total: rows.length, from: rows.length ? start + 1 : 0, to: Math.min(start + size, rows.length) }
}

/** The full record the product-update function expects, with only Active changed. It rewrites every field, so nothing may be left out. */
export function activeSwitchRequest(p: { id: string; sku: string | null; brand_id: string | null; product_line: string; flavour: string; is_own_brand: boolean; selling_price: string | number | null; cost_price?: string | number | null; items_per_half_pack?: number | null; packs_per_box?: number | null; puffs?: number | null; units_per_carton?: number | null }, active: boolean) {
  if (!p.sku || !p.brand_id) throw Error('This product has no SKU or brand. Open it with Edit to complete it.')
  /** The server refuses these and the refused request then blocks syncing, so stop here with a plain message. */
  if (p.is_own_brand) {
    const money = (v: string | number | null | undefined) => v == null || String(v).trim() === '' || /^\d+(\.\d{1,2})?$/.test(String(v).trim())
    if (active && (p.selling_price == null || String(p.selling_price).trim() === '')) throw Error('Set a selling price before turning this product on. Open it with Edit.')
    if (!money(p.selling_price) || !money(p.cost_price)) throw Error('Prices must have at most two decimal places. Open it with Edit to correct them.')
  }
  return {
    id: p.id, currency: 'USD', sku: p.sku, product_line: p.product_line, flavour: p.flavour, brand_id: p.brand_id, is_own_brand: p.is_own_brand,
    selling_price: p.is_own_brand ? p.selling_price ?? null : null, cost_price: p.is_own_brand ? p.cost_price ?? null : null,
    items_per_half_pack: p.items_per_half_pack ?? null, packs_per_box: p.packs_per_box ?? null, puffs: p.puffs ?? null, units_per_carton: p.units_per_carton ?? null, active,
  }
}
