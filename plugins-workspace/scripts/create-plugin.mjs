#!/usr/bin/env node
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(fileURLToPath(new URL('..', import.meta.url)))
const rawId = (process.argv[2] || '').trim().toLowerCase()

if (!/^[a-z][a-z0-9-]{1,48}$/.test(rawId)) {
  console.error('Uso: npm run create-plugin -- <id-do-plugin>')
  console.error('Exemplo: npm run create-plugin -- cat-pomodoro-pro')
  process.exit(1)
}

const destDir = join(root, 'community', rawId)
if (existsSync(destDir)) {
  console.error(`Erro: o plugin "${rawId}" já existe em ${destDir}`)
  process.exit(1)
}

mkdirSync(destDir, { recursive: true })
cpSync(join(root, 'template-plugin'), destDir, { recursive: true })

const manifestPath = join(destDir, 'manifest.json')
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
const displayName = rawId
  .split('-')
  .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
  .join('')

manifest.id = rawId
manifest.name = displayName
manifest.shortName = displayName.slice(0, 14)
manifest.route = `#/plugins/${rawId}`
manifest.distribution.packageName = `@cathub/plugin-${rawId}`
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8')

console.log(`Plugin criado em: ${destDir}`)
console.log('Próximos passos:')
console.log(`  1. Edite ${join('community', rawId, 'index.html')} e main.js`)
console.log(`  2. Empacote com: npm run build:plugin -- ${join('community', rawId)}`)
console.log('  3. Importe o arquivo gerado em dist-packages/ direto na Central de Plugins do CatHub!')
