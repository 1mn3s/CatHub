import { createHash } from 'node:crypto'
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const version = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')).version
if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) throw new Error('Invalid release version')
const deb = resolve(process.argv[2] || '')
const outDir = resolve(process.argv[3] || 'artifacts/arch-package')
if (!process.argv[2] || !deb.endsWith('.deb')) throw new Error('Usage: node scripts/prepare-arch-package.mjs <release.deb> [output-directory]')
const hash = createHash('sha256').update(readFileSync(deb)).digest('hex')
const name = `CatHub-${version}-linux-amd64.deb`
mkdirSync(outDir, { recursive: true })
if (resolve(outDir, name) !== deb) copyFileSync(deb, resolve(outDir, name))
const template = readFileSync(resolve(root, 'packaging/arch/PKGBUILD.in'), 'utf8')
writeFileSync(resolve(outDir, 'PKGBUILD'), template
  .replaceAll('@VERSION@', version.replaceAll('-', '_'))
  .replaceAll('@DEB@', name)
  .replaceAll('@SHA256@', hash))
console.log(`Prepared Arch package ${version} from ${basename(deb)} (SHA-256 ${hash})`)
