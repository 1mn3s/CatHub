export type CountryRecord = {
  code: string
  name: string
  capital: string
  region: string
  population: number
  areaKm2: number
  currencies: string[]
  languages: string[]
  flag: string
  latlng: [number, number]
}

export const OFFLINE_COUNTRIES: readonly CountryRecord[] = [
  { code: 'BR', name: 'Brasil', capital: 'Brasília', region: 'América do Sul', population: 212559417, areaKm2: 8515767, currencies: ['BRL (Real)'], languages: ['Português'], flag: '🇧🇷', latlng: [-15.79, -47.88] },
  { code: 'PT', name: 'Portugal', capital: 'Lisboa', region: 'Europa', population: 10305564, areaKm2: 92090, currencies: ['EUR (Euro)'], languages: ['Português'], flag: '🇵🇹', latlng: [38.72, -9.14] },
  { code: 'US', name: 'Estados Unidos', capital: 'Washington, D.C.', region: 'América do Norte', population: 331893745, areaKm2: 9372610, currencies: ['USD (Dólar)'], languages: ['Inglês'], flag: '🇺🇸', latlng: [38.9, -77.04] },
  { code: 'JP', name: 'Japão', capital: 'Tóquio', region: 'Ásia', population: 125836021, areaKm2: 377930, currencies: ['JPY (Iene)'], languages: ['Japonês'], flag: '🇯🇵', latlng: [35.68, 139.69] },
  { code: 'DE', name: 'Alemanha', capital: 'Berlim', region: 'Europa', population: 83240525, areaKm2: 357114, currencies: ['EUR (Euro)'], languages: ['Alemão'], flag: '🇩🇪', latlng: [52.52, 13.4] },
  { code: 'FR', name: 'França', capital: 'Paris', region: 'Europa', population: 67391582, areaKm2: 551695, currencies: ['EUR (Euro)'], languages: ['Francês'], flag: '🇫🇷', latlng: [48.86, 2.35] },
  { code: 'GB', name: 'Reino Unido', capital: 'Londres', region: 'Europa', population: 67215293, areaKm2: 242900, currencies: ['GBP (Libra)'], languages: ['Inglês'], flag: '🇬🇧', latlng: [51.51, -0.13] },
  { code: 'AR', name: 'Argentina', capital: 'Buenos Aires', region: 'América do Sul', population: 45376763, areaKm2: 2780400, currencies: ['ARS (Peso)'], languages: ['Espanhol'], flag: '🇦🇷', latlng: [-34.6, -58.38] },
  { code: 'CA', name: 'Canadá', capital: 'Ottawa', region: 'América do Norte', population: 38005238, areaKm2: 9984670, currencies: ['CAD (Dólar)'], languages: ['Inglês', 'Francês'], flag: '🇨🇦', latlng: [45.42, -75.7] },
  { code: 'IT', name: 'Itália', capital: 'Roma', region: 'Europa', population: 59554023, areaKm2: 301336, currencies: ['EUR (Euro)'], languages: ['Italiano'], flag: '🇮🇹', latlng: [41.9, 12.5] },
  { code: 'ES', name: 'Espanha', capital: 'Madri', region: 'Europa', population: 47351567, areaKm2: 505992, currencies: ['EUR (Euro)'], languages: ['Espanhol'], flag: '🇪🇸', latlng: [40.42, -3.7] },
  { code: 'IN', name: 'Índia', capital: 'Nova Délhi', region: 'Ásia', population: 1380004385, areaKm2: 3287590, currencies: ['INR (Rupia)'], languages: ['Hindi', 'Inglês'], flag: '🇮🇳', latlng: [28.61, 77.21] },
  { code: 'CN', name: 'China', capital: 'Pequim', region: 'Ásia', population: 1402112000, areaKm2: 9706961, currencies: ['CNY (Yuan)'], languages: ['Mandarim'], flag: '🇨🇳', latlng: [39.9, 116.41] },
  { code: 'AU', name: 'Austrália', capital: 'Camberra', region: 'Oceania', population: 25687041, areaKm2: 7692024, currencies: ['AUD (Dólar)'], languages: ['Inglês'], flag: '🇦🇺', latlng: [-35.28, 149.13] },
  { code: 'ZA', name: 'África do Sul', capital: 'Pretória', region: 'África', population: 59308690, areaKm2: 1221037, currencies: ['ZAR (Rand)'], languages: ['Inglês', 'Zulu', 'Africâner'], flag: '🇿🇦', latlng: [-25.75, 28.19] },
  { code: 'MX', name: 'México', capital: 'Cidade do México', region: 'América do Norte', population: 128932753, areaKm2: 1964375, currencies: ['MXN (Peso)'], languages: ['Espanhol'], flag: '🇲🇽', latlng: [19.43, -99.13] }
]

export function parseRestCountriesResponse(jsonText: string): CountryRecord[] {
  const arr = JSON.parse(jsonText) as Array<{
    cca2?: string
    name?: { common?: string }
    capital?: string[]
    region?: string
    population?: number
    area?: number
    currencies?: Record<string, { name?: string }>
    languages?: Record<string, string>
    flag?: string
    latlng?: number[]
  }>
  if (!Array.isArray(arr)) return []
  return arr.slice(0, 20).map((c) => ({
    code: c.cca2 || '',
    name: c.name?.common || 'Desconhecido',
    capital: c.capital?.[0] || 'N/A',
    region: c.region || 'N/A',
    population: c.population || 0,
    areaKm2: c.area || 0,
    currencies: c.currencies ? Object.entries(c.currencies).map(([k, v]) => `${k} (${v.name || k})`) : [],
    languages: c.languages ? Object.values(c.languages) : [],
    flag: c.flag || '🏳️',
    latlng: [c.latlng?.[0] ?? 0, c.latlng?.[1] ?? 0]
  }))
}
