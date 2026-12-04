import type { SupabaseClient } from '@supabase/supabase-js'
import type { LocalDb } from './db'
import { likelyDuplicates, type Nearby } from './geo'
import type { Outlet } from './types'

type Candidate = { retail_name: string; owner_phone?: string; staff_phone?: string; lat: number; lng: number }

/** The ways one local number may be stored in the database: 07701234567, +9647701234567, 9647701234567. */
const phoneForms = (p?: string) => {
  const d = (p ?? '').replace(/\D/g, '').replace(/^(00)?964/, '').replace(/^0+/, '')
  return d.length >= 9 ? [`0${d}`, `+964${d}`, `964${d}`] : []
}

/**
 * Looks for a client that is probably the same as a new one: first on the phone, then, when online,
 * in the database. Returns the closest match, or nothing so the client can be saved at once.
 * If the database cannot be reached, the phone's own list still applies.
 */
export async function findExistingClient(
  db: LocalDb,
  remote: SupabaseClient | null,
  candidate: Candidate,
  radiusM: number,
): Promise<Nearby | undefined> {
  const rows: Outlet[] = await db.outlets.toArray()
  if (remote && navigator.onLine) {
    try {
      const cols = 'id,retail_name,owner_phone,staff_phone,lat,lng'
      const name = candidate.retail_name.trim().replace(/[%_]/g, '')
      const none = { data: [] as unknown[] }
      const forms = [...phoneForms(candidate.owner_phone), ...phoneForms(candidate.staff_phone)].join(',')
      const [byPhone, byName] = await Promise.all([
        forms ? remote.from('outlets').select(cols).or(`owner_phone.in.(${forms}),staff_phone.in.(${forms})`).limit(20) : Promise.resolve(none),
        name ? remote.from('outlets').select(cols).ilike('retail_name', `%${name}%`).limit(50) : Promise.resolve(none),
      ])
      for (const found of [byPhone.data, byName.data]) if (found) rows.push(...(found as unknown as Outlet[]))
    } catch { /* offline or blocked: use the phone's list only */ }
  }
  return likelyDuplicates(rows, candidate, radiusM)[0]
}
