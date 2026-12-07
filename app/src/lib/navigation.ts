const validDestination = (lat: number, lng: number) => typeof lat === 'number' && typeof lng === 'number' && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180

/** Uses only the stored destination. The external app determines its own origin. */
export function googleMapsNavigation(lat: number, lng: number): string | null {
  if (!validDestination(lat,lng)) return null
  const query = new URLSearchParams({ api: '1', destination: `${lat},${lng}`, travelmode: 'driving', dir_action: 'navigate' })
  return 'https://www.google.com/maps/dir/?' + query.toString()
}

/** Text for sharing a store: name, address, a Waze link, a Google Maps link and the plain coordinates. Null without a valid location. */
export function locationShareText(name: string, address: string | undefined, lat: number, lng: number): string | null {
  if (!validDestination(lat,lng)) return null
  // Plain commas on purpose: %2C-encoded links showed 'no results' in Google Maps and Waze.
  const link = `https://www.google.com/maps?q=${lat},${lng}`
  // Waze shows "No results" for coordinates alone (device test); the store name lets it match the place at that point.
  const waze = `https://waze.com/ul?q=${encodeURIComponent(name.trim())}&ll=${lat},${lng}&navigate=yes`
  return [name.trim(), address?.trim(), link, 'Waze: ' + waze, `${lat}, ${lng}`].filter(Boolean).join('\n')
}
