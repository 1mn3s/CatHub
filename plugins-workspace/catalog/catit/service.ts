export function generateSecurePassword(length = 20): string {
  const alphabet = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!@#$%^&*()-_=+'
  const len = Math.max(8, Math.min(128, Math.round(length)))
  const bytes = new Uint32Array(len)
  globalThis.crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('')
}

export function calculateIpv4Subnet(cidr: string): {
  cidr: string
  network: string
  broadcast: string
  netmask: string
  firstHost: string
  lastHost: string
  usableHosts: number
} {
  const [ipStr, prefixStr] = cidr.trim().split('/')
  const prefix = Number(prefixStr)
  const parts = (ipStr || '').split('.').map(Number)
  if (parts.length !== 4 || parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)) {
    throw new Error('Endereço IPv4 inválido.')
  }
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) {
    throw new Error('Prefixo CIDR deve estar entre /0 e /32.')
  }
  const ipNum = ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0
  const mask = prefix === 0 ? 0 : (~0 << (32 - prefix)) >>> 0
  const net = (ipNum & mask) >>> 0
  const bcast = (net | (~mask >>> 0)) >>> 0
  const toIp = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.')
  const total = 2 ** (32 - prefix)
  const usableHosts = prefix >= 31 ? total : Math.max(0, total - 2)
  return {
    cidr: `${toIp(net)}/${prefix}`,
    network: toIp(net),
    broadcast: toIp(bcast),
    netmask: toIp(mask),
    firstHost: prefix >= 31 ? toIp(net) : toIp((net + 1) >>> 0),
    lastHost: prefix >= 31 ? toIp(bcast) : toIp((bcast - 1) >>> 0),
    usableHosts
  }
}

export function jsonArrayToCsv(jsonText: string): string {
  const parsed = JSON.parse(jsonText) as Array<Record<string, unknown>>
  if (!Array.isArray(parsed) || parsed.length === 0) throw new Error('Informe um array JSON de objetos.')
  const headers = Array.from(new Set(parsed.flatMap((row) => Object.keys(row || {}))))
  const esc = (v: unknown) => {
    const s = v === null || v === undefined ? '' : String(v)
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  return [headers.join(','), ...parsed.map((row) => headers.map((h) => esc(row?.[h])).join(','))].join('\n')
}

export function explainCronExpression(expr: string): string {
  const parts = expr.trim().split(/\s+/)
  if (parts.length !== 5) throw new Error('Expressão Cron deve possuir exatamente 5 campos (min hora dia mês dia-da-semana).')
  const [min, hour, dom, mon, dow] = parts
  return `Minuto: ${min} | Hora: ${hour} | Dia do mês: ${dom} | Mês: ${mon} | Dia da semana: ${dow}`
}

export function hexToRgbHsl(hex: string): { rgb: string; hsl: string } {
  const clean = hex.trim().replace(/^#/, '')
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) throw new Error('Informe uma cor HEX de 6 dígitos (ex.: #277966).')
  const r = parseInt(clean.slice(0, 2), 16)
  const g = parseInt(clean.slice(2, 4), 16)
  const b = parseInt(clean.slice(4, 6), 16)
  const rf = r / 255
  const gf = g / 255
  const bf = b / 255
  const max = Math.max(rf, gf, bf)
  const min = Math.min(rf, gf, bf)
  const l = (max + min) / 2
  let h = 0
  let s = 0
  if (max !== min) {
    const d = max - min
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
    if (max === rf) h = (gf - bf) / d + (gf < bf ? 6 : 0)
    else if (max === gf) h = (bf - rf) / d + 2
    else h = (rf - gf) / d + 4
    h *= 60
  }
  return {
    rgb: `rgb(${r}, ${g}, ${b})`,
    hsl: `hsl(${Math.round(h)}, ${Math.round(s * 100)}%, ${Math.round(l * 100)}%)`
  }
}
