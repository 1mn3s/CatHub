import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { networkInterfaces } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { config as dotenv } from 'dotenv'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
dotenv({ path: join(root, '.env'), quiet: true })

const port = process.env.PORT || '8787'
const dataDir = resolve(root, process.env.DATA_DIR || './data')

function isTailscaleIpv4(address) {
  const parts = String(address || '').split('.').map(Number)
  return (
    parts.length === 4 &&
    parts.every((n) => Number.isInteger(n) && n >= 0 && n <= 255) &&
    parts[0] === 100 &&
    parts[1] >= 64 &&
    parts[1] <= 127
  )
}

function detectTailscaleIp() {
  try {
    for (const entries of Object.values(networkInterfaces())) {
      if (!entries) continue
      for (const entry of entries) {
        if (!entry || entry.internal) continue
        if ((entry.family === 'IPv4' || entry.family === 4) && isTailscaleIpv4(entry.address)) {
          return entry.address
        }
      }
    }
  } catch {
    // ignore
  }
  return ''
}

function readSavedTailscaleIp() {
  const file = join(dataDir, 'network-config.json')
  if (!existsSync(file)) return ''
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'))
    return typeof parsed?.tailscaleIp === 'string' ? parsed.tailscaleIp.trim() : ''
  } catch {
    return ''
  }
}

function toDisplayOrigin(target) {
  const clean = String(target || '').trim().replace(/\/+$/, '')
  if (!clean) return ''
  if (/^https?:\/\//i.test(clean)) return clean
  if (clean.includes(':')) return `http://${clean}`
  if (clean.toLowerCase().endsWith('.ts.net')) return `https://${clean}`
  return `http://${clean}:${port}`
}

const envTailscaleIp =
  process.env.TAILSCALE_IP?.trim() || process.env.CATSTUDY_TAILSCALE_IP?.trim() || ''
const savedTailscaleIp = readSavedTailscaleIp()
const detectedTailscaleIp = detectTailscaleIp()
const effectiveTailscale = envTailscaleIp || savedTailscaleIp || detectedTailscaleIp

const origins = new Set([`http://127.0.0.1:${port}`, `http://localhost:${port}`])
for (const existing of (process.env.PUBLIC_ORIGIN || '').split(',')) {
  const clean = existing.trim().replace(/\/+$/, '')
  if (clean) origins.add(clean)
}
for (const candidate of [envTailscaleIp, savedTailscaleIp, detectedTailscaleIp]) {
  const origin = toDisplayOrigin(candidate)
  if (origin) origins.add(origin)
}

console.log('==================================================')
console.log('  CatHub · Modo Servidor (Tailscale / Rede)')
console.log('==================================================')
console.log(`  Local PC  : http://127.0.0.1:${port}`)
if (effectiveTailscale) {
  console.log(`  Tailscale : ${toDisplayOrigin(effectiveTailscale)}`)
} else {
  console.log('  Tailscale : nenhum IP 100.x.y.z detectado ou configurado ainda.')
  console.log('              1) Faça login no Tailscale e rode "tailscale ip -4"')
  console.log('              2) Coloque em TAILSCALE_IP= no .env ou em Configurações -> Sincronização')
}
console.log(`  Dados     : ${dataDir}`)
console.log('==================================================\n')

const child = spawn(process.execPath, ['server/dist/index.js'], {
  cwd: root,
  env: {
    ...process.env,
    CATSTUDY_MODE: 'AUTHENTICATED',
    HOST: '0.0.0.0',
    PORT: String(port),
    TAILSCALE_IP: effectiveTailscale,
    PUBLIC_ORIGIN: [...origins].join(',')
  },
  stdio: 'inherit',
  windowsHide: true
})

child.on('error', (error) => {
  console.error(error.message)
  process.exitCode = 1
})
child.on('exit', (code) => {
  process.exitCode = code ?? 1
})
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal))
