import * as Astronomy from 'astronomy-engine'

export type SkyBodyInfo = {
  name: string
  altitude: number
  azimuth: number
  raHours: number
  decDeg: number
  distanceAu: number
  visible: boolean
}

export type AstronomySnapshot = {
  dateIso: string
  moonPhaseAngle: number
  moonIlluminationPct: number
  moonPhaseName: string
  nextLunarEclipseIso: string | null
  bodies: SkyBodyInfo[]
}

export function describeMoonPhase(angleDeg: number): string {
  if (angleDeg < 22.5 || angleDeg >= 337.5) return 'Lua Nova'
  if (angleDeg < 67.5) return 'Crescente Côncava'
  if (angleDeg < 112.5) return 'Quarto Crescente'
  if (angleDeg < 157.5) return 'Crescente Gibosa'
  if (angleDeg < 202.5) return 'Lua Cheia'
  if (angleDeg < 247.5) return 'Minguante Gibosa'
  if (angleDeg < 292.5) return 'Quarto Minguante'
  return 'Minguante Côncava'
}

const BODIES: Array<{ label: string; body: Astronomy.Body }> = [
  { label: 'Sol', body: Astronomy.Body.Sun },
  { label: 'Lua', body: Astronomy.Body.Moon },
  { label: 'Mercúrio', body: Astronomy.Body.Mercury },
  { label: 'Vênus', body: Astronomy.Body.Venus },
  { label: 'Marte', body: Astronomy.Body.Mars },
  { label: 'Júpiter', body: Astronomy.Body.Jupiter },
  { label: 'Saturno', body: Astronomy.Body.Saturn },
  { label: 'Urano', body: Astronomy.Body.Uranus },
  { label: 'Netuno', body: Astronomy.Body.Neptune }
]

export function computeAstronomySnapshot(date: Date, lat: number, lon: number): AstronomySnapshot {
  const observer = new Astronomy.Observer(lat, lon, 0)
  const moonPhaseAngle = Astronomy.MoonPhase(date)
  const illum = Astronomy.Illumination(Astronomy.Body.Moon, date)
  let nextLunarEclipseIso: string | null = null
  try {
    const ecl = Astronomy.SearchLunarEclipse(date)
    nextLunarEclipseIso = ecl.peak.date.toISOString()
  } catch {}

  const bodies: SkyBodyInfo[] = BODIES.map(({ label, body }) => {
    const eq = Astronomy.Equator(body, date, observer, true, true)
    const hor = Astronomy.Horizon(date, observer, eq.ra, eq.dec, 'normal')
    return {
      name: label,
      altitude: Number(hor.altitude.toFixed(2)),
      azimuth: Number(hor.azimuth.toFixed(2)),
      raHours: Number(eq.ra.toFixed(2)),
      decDeg: Number(eq.dec.toFixed(2)),
      distanceAu: Number(eq.dist.toFixed(4)),
      visible: hor.altitude > 0
    }
  })

  return {
    dateIso: date.toISOString(),
    moonPhaseAngle: Number(moonPhaseAngle.toFixed(1)),
    moonIlluminationPct: Number((illum.phase_fraction * 100).toFixed(1)),
    moonPhaseName: describeMoonPhase(moonPhaseAngle),
    nextLunarEclipseIso,
    bodies
  }
}
