import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * One press: turn a brand and all its products on or off.
 * On: brand first, then products (a product cannot be active under an inactive brand).
 * Off: products first, then brand. Our own products with no selling price cannot be switched on;
 * they stay off and are counted so the owner can fix them.
 */
export async function setBrandActive(client: SupabaseClient, brand: { id: string; is_own: boolean }, on: boolean) {
  const check = (error: { message: string } | null) => { if (error) throw Error(error.message) }
  if (!on) {
    check((await client.from('products').update({ active: false }).eq('brand_id', brand.id)).error)
    check((await client.from('survey_brands').update({ active: false }).eq('id', brand.id)).error)
    return { stillOff: 0 }
  }
  check((await client.from('survey_brands').update({ active: true }).eq('id', brand.id)).error)
  let products = client.from('products').update({ active: true }).eq('brand_id', brand.id)
  if (brand.is_own) products = products.not('selling_price', 'is', null)
  check((await products).error)
  const left = await client.from('products').select('id', { count: 'exact', head: true }).eq('brand_id', brand.id).eq('active', false)
  check(left.error)
  return { stillOff: left.count ?? 0 }
}
