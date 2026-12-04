export type WeatherForecast = {
  city: string
  country: string
  latitude: number
  longitude: number
  currentTemp: number
  windSpeedKmh: number
  weatherCode: number
  unitSymbol: string
  fetchedAt: string
  daily: Array<{
    date: string
    min: number
    max: number
    rainMm: number
    code: number
  }>
}

export function describeWmoCode(code: number): string {
  if (code === 0) return 'Céu limpo'
  if (code <= 3) return 'Parcialmente nublado'
  if (code <= 48) return 'Nevoeiro'
  if (code <= 57) return 'Garoa'
  if (code <= 67) return 'Chuva'
  if (code <= 77) return 'Neve'
  if (code <= 82) return 'Pancadas de chuva'
  if (code >= 95) return 'Tempestade'
  return `Código WMO ${code}`
}

export function parseOpenMeteoForecast(
  city: string,
  country: string,
  lat: number,
  lon: number,
  unit: 'celsius' | 'fahrenheit',
  jsonText: string
): WeatherForecast {
  const data = JSON.parse(jsonText) as {
    current?: { temperature_2m?: number; wind_speed_10m?: number; weather_code?: number }
    daily?: {
      time?: string[]
      temperature_2m_min?: number[]
      temperature_2m_max?: number[]
      precipitation_sum?: number[]
      weather_code?: number[]
    }
  }
  const times = data.daily?.time ?? []
  return {
    city,
    country,
    latitude: lat,
    longitude: lon,
    currentTemp: data.current?.temperature_2m ?? 0,
    windSpeedKmh: data.current?.wind_speed_10m ?? 0,
    weatherCode: data.current?.weather_code ?? 0,
    unitSymbol: unit === 'fahrenheit' ? '°F' : '°C',
    fetchedAt: new Date().toISOString(),
    daily: times.map((date, i) => ({
      date,
      min: data.daily?.temperature_2m_min?.[i] ?? 0,
      max: data.daily?.temperature_2m_max?.[i] ?? 0,
      rainMm: data.daily?.precipitation_sum?.[i] ?? 0,
      code: data.daily?.weather_code?.[i] ?? 0
    }))
  }
}
