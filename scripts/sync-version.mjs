import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')

function parseVersion(raw) {
  const clean = String(raw || '').trim().replace(/^v/i, '')
  const match = clean.match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/)
  if (!match) {
    throw new Error(`Versão SemVer inválida: "${raw}". Use formato X.Y.Z ou X.Y.Z-alpha.N`)
  }
  const major = Number(match[1])
  const minor = Number(match[2])
  const patch = Number(match[3])
  const prerelease = match[4] || ''
  // Deterministic Android versionCode (fits well under Google Play's 2100000000 limit)
  // Format: M * 100_000_000 + m * 1_000_000 + p * 10_000 + preOffset (stable = +9000)
  let preOffset = 9000
  if (prerelease) {
    const nums = prerelease.match(/\d+/g)?.map(Number) || [1]
    const lastNum = nums[nums.length - 1] || 1
    const baseNum = nums.length > 1 ? Math.min(9, nums[0]) * 100 + Math.min(999, lastNum) : Math.min(999, lastNum)
    if (prerelease.startsWith('alpha')) preOffset = 1000 + baseNum
    else if (prerelease.startsWith('beta')) preOffset = 3000 + baseNum
    else if (prerelease.startsWith('rc')) preOffset = 6000 + baseNum
    else preOffset = 500 + baseNum
  }
  const versionCode = major * 100_000_000 + minor * 1_000_000 + patch * 10_000 + preOffset
  return { version: clean, major, minor, patch, prerelease, versionCode }
}

function updateJsonVersion(relPath, version) {
  const full = resolve(root, relPath)
  if (!existsSync(full)) return
  const json = JSON.parse(readFileSync(full, 'utf8'))
  json.version = version
  writeFileSync(full, JSON.stringify(json, null, 2) + '\n', 'utf8')
}

const argVersion = process.argv[2]
const rootPkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'))
const info = parseVersion(argVersion || rootPkg.version)

updateJsonVersion('package.json', info.version)
updateJsonVersion('server/package.json', info.version)
updateJsonVersion('web/package.json', info.version)
updateJsonVersion('src-tauri/tauri.conf.json', info.version)

// Keep npm ci and Cargo --locked reproducible after changing release versions.
const npmLockPath = resolve(root, 'package-lock.json')
if (existsSync(npmLockPath)) {
  const lock = JSON.parse(readFileSync(npmLockPath, 'utf8'))
  lock.version = info.version
  for (const path of ['', 'server', 'web']) {
    if (lock.packages?.[path]) lock.packages[path].version = info.version
  }
  writeFileSync(npmLockPath, JSON.stringify(lock, null, 2) + '\n', 'utf8')
}

// server/src/version.ts
writeFileSync(
  resolve(root, 'server/src/version.ts'),
  `export const APP_VERSION = '${info.version}'\n`,
  'utf8'
)

// src-tauri/Cargo.toml
const cargoPath = resolve(root, 'src-tauri/Cargo.toml')
if (existsSync(cargoPath)) {
  const cargo = readFileSync(cargoPath, 'utf8').replace(
    /^version\s*=\s*"[^"]+"/m,
    `version = "${info.version}"`
  )
  writeFileSync(cargoPath, cargo, 'utf8')
}

const cargoLockPath = resolve(root, 'src-tauri/Cargo.lock')
if (existsSync(cargoLockPath)) {
  const lock = readFileSync(cargoLockPath, 'utf8').replace(
    /(\[\[package\]\]\r?\nname = "cathub-desktop"\r?\nversion = ")[^"]+("|$)/,
    `$1${info.version}$2`
  )
  writeFileSync(cargoLockPath, lock, 'utf8')
}

// android/app/build.gradle.kts
const gradlePath = resolve(root, 'android/app/build.gradle.kts')
if (existsSync(gradlePath)) {
  const gradle = readFileSync(gradlePath, 'utf8')
    .replace(/versionCode\s*=\s*\d+/, `versionCode = ${info.versionCode}`)
    .replace(/versionName\s*=\s*"[^"]+"/, `versionName = "${info.version}"`)
  writeFileSync(gradlePath, gradle, 'utf8')
}

console.log(`Synced CatHub version -> ${info.version} (Android versionCode=${info.versionCode})`)
