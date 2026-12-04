#!/usr/bin/env node
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildOfficialSuites } from './build-suites.mjs'

const root = resolve(fileURLToPath(new URL('..', import.meta.url)))
const sdkBridgePath = join(root, 'sdk', 'cathub-bridge.js')
const distDir = join(root, 'dist-packages')
mkdirSync(distDir, { recursive: true })

function collectFiles(dirPath, base = dirPath) {
  const out = {}
  for (const entry of readdirSync(dirPath, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue
    const full = join(dirPath, entry.name)
    if (entry.isDirectory()) {
      Object.assign(out, collectFiles(full, base))
    } else if (entry.isFile()) {
      const rel = relative(base, full).replace(/\\/g, '/')
      out[rel] = readFileSync(full, 'utf8')
    }
  }
  return out
}

function packagePluginDir(pluginDir) {
  const absDir = resolve(root, pluginDir)
  const manifestPath = join(absDir, 'manifest.json')
  if (!existsSync(manifestPath)) {
    throw new Error(`manifest.json não encontrado em ${absDir}`)
  }
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  const files = collectFiles(absDir)
  delete files['manifest.json']
  if (!files['cathub-bridge.js'] && existsSync(sdkBridgePath)) {
    files['cathub-bridge.js'] = readFileSync(sdkBridgePath, 'utf8')
  }

  const canonicalFiles = Object.keys(files)
    .sort()
    .reduce((acc, k) => {
      acc[k] = files[k]
      return acc
    }, {})

  const hashManifest = { ...manifest, distribution: { ...manifest.distribution, sha256: null } }
  const payloadForHash = JSON.stringify({ manifest: hashManifest, files: canonicalFiles })
  const sha256 = createHash('sha256').update(payloadForHash, 'utf8').digest('hex')

  const pkg = {
    format: 'cathub-plugin-package',
    schemaVersion: 1,
    builtAt: new Date().toISOString(),
    sha256,
    manifest: {
      ...hashManifest,
      distribution: {
        ...(manifest.distribution || {}),
        sha256
      }
    },
    files: canonicalFiles
  }

  const fileName = `${manifest.id}.cathub-plugin.json`
  const outPath = join(distDir, fileName)
  const serialized = JSON.stringify(pkg, null, 2)
  writeFileSync(outPath, serialized, 'utf8')
  const sizeBytes = statSync(outPath).size
  console.log(`✔ Empacotado ${manifest.id} v${manifest.version} -> dist-packages/${fileName} (${sizeBytes} B, sha256:${sha256.slice(0, 12)}…)`)
  return {
    id: manifest.id,
    name: manifest.name,
    version: manifest.version,
    fileName,
    sizeBytes,
    sha256,
    manifest: pkg.manifest,
    ...(process.env.CATHUB_PLUGIN_DOWNLOAD_BASE ? { downloadUrl: `${process.env.CATHUB_PLUGIN_DOWNLOAD_BASE.replace(/\/$/, '')}/${fileName}` } : {})
  }
}

const args = process.argv.slice(2)
const targets = []

if (args.includes('--all') || args.length === 0) {
  targets.push(...await buildOfficialSuites())
  targets.push('template-plugin')
  const communityDir = join(root, 'community')
  if (existsSync(communityDir)) {
    for (const entry of readdirSync(communityDir, { withFileTypes: true })) {
      if (entry.isDirectory() && existsSync(join(communityDir, entry.name, 'manifest.json'))) {
        targets.push(join('community', entry.name))
      }
    }
  }
} else {
  targets.push(...args.filter((a) => !a.startsWith('--')))
}

const built = targets.map((t) => packagePluginDir(t))
let previous = []
if (!args.includes('--all') && args.length > 0 && existsSync(join(distDir, 'catalog.json'))) {
  try { previous = JSON.parse(readFileSync(join(distDir, 'catalog.json'), 'utf8')).packages || [] } catch {}
}
const entries = [...new Map([...previous, ...built].map(entry => [entry.id, entry])).values()]
const catalog = {
  schemaVersion: 2,
  generatedAt: new Date().toISOString(),
  packages: entries
}
writeFileSync(join(distDir, 'catalog.json'), JSON.stringify(catalog, null, 2) + '\n', 'utf8')
writeFileSync(join(distDir, 'plugin-catalog.json'), JSON.stringify(catalog, null, 2) + '\n', 'utf8')
console.log(`✔ Catálogo atualizado: dist-packages/catalog.json (${entries.length} pacote(s))`)
