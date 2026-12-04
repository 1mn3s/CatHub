export type GeoPoint = {
  lat: number
  lon: number
  label: string
}

export function haversineDistanceKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const R = 6371.0088
  const toRad = (deg: number) => (deg * Math.PI) / 180
  const dLat = toRad(b.lat - a.lat)
  const dLon = toRad(b.lon - a.lon)
  const lat1 = toRad(a.lat)
  const lat2 = toRad(b.lat)
  const sinDLat = Math.sin(dLat / 2)
  const sinDLon = Math.sin(dLon / 2)
  const h = sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLon * sinDLon
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)))
}

export function parseNominatimResponse(jsonText: string): GeoPoint[] {
  const list = JSON.parse(jsonText) as Array<{ lat?: string; lon?: string; display_name?: string }>
  return (Array.isArray(list) ? list : [])
    .slice(0, 8)
    .map((item) => ({
      lat: Number(item.lat),
      lon: Number(item.lon),
      label: item.display_name || 'Local'
    }))
    .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon))
}
