import { phoneKey } from './phone'
import type { Outlet } from './types'

/** Distance in metres between two GPS points. */
export function distanceM(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const rad = (d: number) => (d * Math.PI) / 180
  const a =
    Math.sin(rad(lat2 - lat1) / 2) ** 2 +
    Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lng2 - lng1) / 2) ** 2
  return 6371000 * 2 * Math.asin(Math.sqrt(a))
}

export interface Nearby { id: string; retail_name: string; distance_m: number }

/** Outlets already on the phone that sit within `radiusM` of a point, nearest first. */
export function nearbyOutlets(outlets: Outlet[], lat: number, lng: number, radiusM: number): Nearby[] {
  return outlets
    .map((o) => ({ id: o.id, retail_name: o.retail_name, distance_m: distanceM(lat, lng, o.lat, o.lng) }))
    .filter((n) => n.distance_m <= radiusM)
    .sort((a, b) => a.distance_m - b.distance_m)
}

const normName = (s: string) => s.toLowerCase().replace(/[ً-ٟ]/g, '').replace(/\s+/g, ' ').trim()

/**
 * Outlets on the phone that are probably the same shop as a new one: a similar name within `radiusM`,
 * or the same owner phone. A different shop that merely sits nearby is not a duplicate. Nearest first.
 */
export function likelyDuplicates(
  outlets: Outlet[],
  candidate: { retail_name: string; owner_phone?: string; staff_phone?: string; lat: number; lng: number },
  radiusM: number,
): Nearby[] {
  const name = normName(candidate.retail_name)
  // Owner and staff phones are both references; a number matches either one on an existing client.
  const phones = new Set([candidate.owner_phone, candidate.staff_phone].map(phoneKey).filter(Boolean))
  return outlets
    .map((o) => ({ o, distance_m: distanceM(candidate.lat, candidate.lng, o.lat, o.lng) }))
    .filter(({ o, distance_m }) => {
      const other = normName(o.retail_name)
      const similar = other === name || (other.length >= 4 && name.length >= 4 && (other.includes(name) || name.includes(other)))
      const samePhone = [o.owner_phone, o.staff_phone].some((p) => phones.has(phoneKey(p)))
      return (similar && distance_m <= radiusM) || samePhone
    })
    .map(({ o, distance_m }) => ({ id: o.id, retail_name: o.retail_name, distance_m }))
    .sort((a, b) => a.distance_m - b.distance_m)
}

export interface Position { lat: number; lng: number; accuracy_m: number; captured_at: string }

/** Ask the phone for its position. Rejects with a readable message. */
export function getPosition(): Promise<Position> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) return reject(new Error('This phone has no GPS available'))
    navigator.geolocation.getCurrentPosition(
      (p) => {
        const {latitude: lat, longitude: lng, accuracy: accuracy_m} = p.coords
        if (!Number.isFinite(lat) || Math.abs(lat)>90 || !Number.isFinite(lng) || Math.abs(lng)>180 || !Number.isFinite(accuracy_m) || accuracy_m<0 || !Number.isFinite(p.timestamp)) {
          reject(new Error('The device returned an invalid location. Please capture again.')); return
        }
        resolve({ lat, lng, accuracy_m, captured_at: new Date(p.timestamp).toISOString() })
      },
      (e) => reject(new Error(e.code === e.PERMISSION_DENIED
        ? 'Location is blocked for this site. Allow location for this site in your phone browser settings, then tap Capture at store again.'
        : 'Could not get a GPS position. Move to an open area and tap Capture at store again.')),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 },
    )
  })
}
