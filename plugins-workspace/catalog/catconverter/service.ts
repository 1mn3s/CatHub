export type UnitSpec = {
  id: string
  label: string
  toBase: (v: number) => number
  fromBase: (v: number) => number
}

const linear = (id: string, label: string, factor: number): UnitSpec => ({
  id,
  label,
  toBase: (v) => v * factor,
  fromBase: (v) => v / factor
})

export const UNIT_DOMAINS: Record<string, { label: string; units: UnitSpec[] }> = {
  length: {
    label: 'Comprimento',
    units: [
      linear('m', 'Metro (m)', 1),
      linear('km', 'Quilômetro (km)', 1000),
      linear('cm', 'Centímetro (cm)', 0.01),
      linear('mm', 'Milímetro (mm)', 0.001),
      linear('mi', 'Milha (mi)', 1609.344),
      linear('yd', 'Jarda (yd)', 0.9144),
      linear('ft', 'Pé (ft)', 0.3048),
      linear('in', 'Polegada (in)', 0.0254),
      linear('nm_naut', 'Milha náutica (nmi)', 1852)
    ]
  },
  mass: {
    label: 'Massa',
    units: [
      linear('kg', 'Quilograma (kg)', 1),
      linear('g', 'Grama (g)', 0.001),
      linear('mg', 'Miligrama (mg)', 1e-6),
      linear('t', 'Tonelada (t)', 1000),
      linear('lb', 'Libra (lb)', 0.45359237),
      linear('oz', 'Onça (oz)', 0.028349523125)
    ]
  },
  temperature: {
    label: 'Temperatura',
    units: [
      { id: 'C', label: 'Celsius (°C)', toBase: (v) => v + 273.15, fromBase: (k) => k - 273.15 },
      { id: 'F', label: 'Fahrenheit (°F)', toBase: (v) => ((v - 32) * 5) / 9 + 273.15, fromBase: (k) => ((k - 273.15) * 9) / 5 + 32 },
      { id: 'K', label: 'Kelvin (K)', toBase: (v) => v, fromBase: (k) => k }
    ]
  },
  area: {
    label: 'Área',
    units: [
      linear('m2', 'Metro quadrado (m²)', 1),
      linear('km2', 'Quilômetro quadrado (km²)', 1e6),
      linear('ha', 'Hectare (ha)', 10000),
      linear('acre', 'Acre', 4046.8564224),
      linear('ft2', 'Pé quadrado (ft²)', 0.09290304)
    ]
  },
  volume: {
    label: 'Volume',
    units: [
      linear('L', 'Litro (L)', 1),
      linear('mL', 'Mililitro (mL)', 0.001),
      linear('m3', 'Metro cúbico (m³)', 1000),
      linear('gal_us', 'Galão EUA (gal)', 3.785411784),
      linear('cup', 'Xícara (240 mL)', 0.24)
    ]
  },
  speed: {
    label: 'Velocidade',
    units: [
      linear('m/s', 'm/s', 1),
      linear('km/h', 'km/h', 1 / 3.6),
      linear('mph', 'Milhas/h (mph)', 0.44704),
      linear('knot', 'Nó (kt)', 0.514444)
    ]
  },
  time: {
    label: 'Tempo',
    units: [
      linear('s', 'Segundo (s)', 1),
      linear('ms', 'Milissegundo (ms)', 0.001),
      linear('min', 'Minuto (min)', 60),
      linear('h', 'Hora (h)', 3600),
      linear('d', 'Dia (d)', 86400),
      linear('wk', 'Semana', 604800)
    ]
  },
  digital: {
    label: 'Armazenamento Digital',
    units: [
      linear('B', 'Byte (B)', 1),
      linear('KB', 'Kilobyte (KB · 1024)', 1024),
      linear('MB', 'Megabyte (MB)', 1024 ** 2),
      linear('GB', 'Gigabyte (GB)', 1024 ** 3),
      linear('TB', 'Terabyte (TB)', 1024 ** 4),
      linear('bit', 'Bit (b)', 0.125)
    ]
  },
  pressure: {
    label: 'Pressão',
    units: [
      linear('Pa', 'Pascal (Pa)', 1),
      linear('kPa', 'Quilopascal (kPa)', 1000),
      linear('bar', 'Bar', 100000),
      linear('atm', 'Atmosfera (atm)', 101325),
      linear('psi', 'PSI', 6894.757)
    ]
  },
  energy: {
    label: 'Energia',
    units: [
      linear('J', 'Joule (J)', 1),
      linear('kJ', 'Quilojoule (kJ)', 1000),
      linear('cal', 'Caloria (cal)', 4.184),
      linear('kcal', 'Quilocaloria (kcal)', 4184),
      linear('Wh', 'Watt-hora (Wh)', 3600),
      linear('kWh', 'Quilowatt-hora (kWh)', 3.6e6)
    ]
  },
  power: {
    label: 'Potência',
    units: [
      linear('W', 'Watt (W)', 1),
      linear('kW', 'Quilowatt (kW)', 1000),
      linear('hp', 'Cavalo-vapor (hp)', 745.699872)
    ]
  },
  angle: {
    label: 'Ângulo',
    units: [
      linear('deg', 'Grau (°)', 1),
      linear('rad', 'Radiano (rad)', 180 / Math.PI),
      linear('grad', 'Grado (gon)', 0.9)
    ]
  }
}

export function convertUnitValue(
  domainKey: string,
  fromUnitId: string,
  toUnitId: string,
  value: number
): number {
  const domain = UNIT_DOMAINS[domainKey]
  if (!domain) throw new Error(`Domínio desconhecido: ${domainKey}`)
  const from = domain.units.find((u) => u.id === fromUnitId)
  const to = domain.units.find((u) => u.id === toUnitId)
  if (!from || !to) throw new Error('Unidade inválida')
  return to.fromBase(from.toBase(value))
}
