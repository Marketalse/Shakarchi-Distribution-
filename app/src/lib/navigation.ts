const validDestination = (lat: number, lng: number) => typeof lat === 'number' && typeof lng === 'number' && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180

/** Uses only the stored destination. The external app determines its own origin. */
export function googleMapsNavigation(lat: number, lng: number): string | null {
  if (!validDestination(lat,lng)) return null
  const query = new URLSearchParams({ api: '1', destination: `${lat},${lng}`, travelmode: 'driving', dir_action: 'navigate' })
  return 'https://www.google.com/maps/dir/?' + query.toString()
}

/** Text for sharing a store: name, address, a Google Maps link, a Waze link and the plain coordinates. Null without a valid location. */
export function locationShareText(name: string, address: string | undefined, lat: number, lng: number): string | null {
  if (!validDestination(lat,lng)) return null
  const link = 'https://www.google.com/maps/search/?' + new URLSearchParams({ api: '1', query: `${lat},${lng}` }).toString()
  const waze = `https://waze.com/ul?ll=${lat},${lng}&navigate=yes`
  return [name.trim(), address?.trim(), 'Google Maps: ' + link, 'Waze: ' + waze, `${lat}, ${lng}`].filter(Boolean).join('\n')
}
