import type { LocalDb } from './db'

/** "Recent" = added or visited within this many days. */
export const RECENT_DAYS = 30

type Row = { id: string; retail_name?: string; created_at?: string; updated_at: string }

/** Newest of added and visited. A client still waiting to upload has no created_at yet, so its save time stands in. */
export function lastActivity(client: Row, visits: Map<string, number>): number {
  return Math.max(Date.parse(client.created_at ?? client.updated_at) || 0, visits.get(client.id) ?? 0)
}

export function recentFirst<T extends Row>(clients: T[], visits: Map<string, number>): T[] {
  return [...clients].sort((a, b) => lastActivity(b, visits) - lastActivity(a, visits) || (a.retail_name ?? '').localeCompare(b.retail_name ?? ''))
}

export function isRecent(client: Row, visits: Map<string, number>, at: Date): boolean {
  return lastActivity(client, visits) >= at.getTime() - RECENT_DAYS * 86_400_000
}

/** Latest visit per client: the last synced server visits plus visits finished (or ordered in) on this phone. */
export async function visitDates(db: LocalDb, ownerId: string): Promise<Map<string, number>> {
  const saved = await db.local_meta.get(`field-table:${ownerId}:visits`)
  const server = saved ? (JSON.parse(saved.value).rows as { outlet_id: string; checked_in_at: string }[]) : []
  const local = (await db.capture_sessions.where('owner_id').equals(ownerId).toArray())
    .filter(s => s.finish_requested || s.finished_at || s.order_taken)
    .map(s => ({ outlet_id: s.outlet_id, checked_in_at: s.opened_at }))
  const latest = new Map<string, number>()
  for (const visit of [...server, ...local]) {
    const time = Date.parse(visit.checked_in_at)
    if (time > (latest.get(visit.outlet_id) ?? 0)) latest.set(visit.outlet_id, time)
  }
  return latest
}
