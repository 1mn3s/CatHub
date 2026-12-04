import { haversineDistanceKm } from '../catmaps/service'

export type Waypoint = {
  name: string
  lat: number
  lon: number
}

export type RouteLeg = {
  from: string
  to: string
  distanceKm: number
  bearingDeg: number
  compass: string
  estimatedMinutes: number
}

export function initialBearingDeg(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const toRad = (d: number) => (d * Math.PI) / 180
  const toDeg = (r: number) => (r * 180) / Math.PI
  const phi1 = toRad(a.lat)
  const phi2 = toRad(b.lat)
  const dLambda = toRad(b.lon - a.lon)
  const y = Math.sin(dLambda) * Math.cos(phi2)
  const x = Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLambda)
  return (toDeg(Math.atan2(y, x)) + 360) % 360
}

export function bearingToCompass(deg: number): string {
  const dirs = ['N', 'NE', 'L', 'SE', 'S', 'SO', 'O', 'NO']
  return dirs[Math.round(deg / 45) % 8]
}

export function computeOfflineRoute(waypoints: Waypoint[], speedKmh: number): {
  legs: RouteLeg[]
  totalDistanceKm: number
  totalMinutes: number
} {
  const safeSpeed = Math.max(1, speedKmh || 60)
  const legs: RouteLeg[] = []
  let totalDistanceKm = 0
  for (let i = 1; i < waypoints.length; i++) {
    const dist = haversineDistanceKm(waypoints[i - 1], waypoints[i])
    const bearing = initialBearingDeg(waypoints[i - 1], waypoints[i])
    const minutes = (dist / safeSpeed) * 60
    totalDistanceKm += dist
    legs.push({
      from: waypoints[i - 1].name,
      to: waypoints[i].name,
      distanceKm: dist,
      bearingDeg: bearing,
      compass: bearingToCompass(bearing),
      estimatedMinutes: minutes
    })
  }
  return {
    legs,
    totalDistanceKm,
    totalMinutes: (totalDistanceKm / safeSpeed) * 60
  }
}

export function buildGpxXml(waypoints: Waypoint[]): string {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const pts = waypoints
    .map((w) => `    <rtept lat="${w.lat}" lon="${w.lon}"><name>${esc(w.name)}</name></rtept>`)
    .join('\n')
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="CatHub CatNavigation">\n  <rte>\n    <name>Rota CatNavigation</name>\n${pts}\n  </rte>\n</gpx>\n`
}
