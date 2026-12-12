const validDestination = (lat: number, lng: number) => typeof lat === 'number' && typeof lng === 'number' && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180

/** Uses only the stored destination. The external app determines its own origin. */
export function googleMapsNavigation(lat: number, lng: number): string | null {
  if (!validDestination(lat,lng)) return null
  const query = new URLSearchParams({ api: '1', destination: `${lat},${lng}`, travelmode: 'driving', dir_action: 'navigate' })
  return 'https://www.google.com/maps/dir/?' + query.toString()
}

/** Waze directions to the saved point; the store name lets Waze match the place (coordinates alone showed No results). */
export function wazeNavigation(name: string, lat: number, lng: number): string | null {
  if (!validDestination(lat,lng)) return null
  return `https://waze.com/ul?q=${encodeURIComponent(name.trim())}&ll=${lat},${lng}&navigate=yes`
}

/** Text for sharing a store: name, address, a Waze link, a Google Maps link and the plain coordinates. Null without a valid location. */
export function locationShareText(name: string, address: string | undefined, lat: number, lng: number): string | null {
  if (!validDestination(lat,lng)) return null
  // Plain commas on purpose: %2C-encoded links showed 'no results' in Google Maps and Waze.
  const link = `https://www.google.com/maps?q=${lat},${lng}`
  const waze = wazeNavigation(name, lat, lng)!
  return [name.trim(), address?.trim(), link, 'Waze: ' + waze, `${lat}, ${lng}`].filter(Boolean).join('\n')
}
