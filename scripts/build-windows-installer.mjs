import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { gzipSync } from 'node:zlib'
import { createHash } from 'node:crypto'

const root = resolve(import.meta.dirname, '..')
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const version = String(pkg.version || '1.0.0').trim()
const versionDigits = version.split('-')[0].split('.').map((n) => Number(n) || 0)
while (versionDigits.length < 4) versionDigits.push(0)
const assemblyVersion = versionDigits.slice(0, 4).join('.')

const cscPath =
  process.env.CSC_PATH ||
  'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe'

if (!existsSync(cscPath)) {
  throw new Error(`Compilador C# (.NET Framework) não encontrado em: ${cscPath}`)
}

const catHubExe = resolve(root, 'src-tauri/target/release/CatHub.exe')
if (!existsSync(catHubExe)) {
  throw new Error(
    `CatHub.exe não encontrado em ${catHubExe}. Rode "npm run build:desktop" primeiro.`
  )
}

const iconPath = resolve(root, 'src-tauri/icons/icon.ico')
const payloadVersion = execFileSync('powershell.exe', [
  '-NoProfile', '-NonInteractive', '-Command',
  `(Get-Item -LiteralPath '${catHubExe.replaceAll("'", "''")}').VersionInfo.ProductVersion`
], { encoding: 'utf8', windowsHide: true }).trim().split('+')[0]
if (payloadVersion !== version) {
  throw new Error(`CatHub.exe é v${payloadVersion}, mas o instalador seria v${version}. Recompile o desktop antes de empacotar.`)
}
if (!existsSync(iconPath)) {
  throw new Error(`Ícone não encontrado em ${iconPath}.`)
}

const outDir = resolve(root, 'installer/dist')
mkdirSync(outDir, { recursive: true })

// Compress CatHub.exe payload into GZip resource
const payloadGzPath = join(outDir, 'CatHub.exe.gz')
console.log(`Compactando ${catHubExe}...`)
const rawExe = readFileSync(catHubExe)
const gzExe = gzipSync(rawExe, { level: 6 })
writeFileSync(payloadGzPath, gzExe)
console.log(
  `Payload: ${(rawExe.length / 1024 / 1024).toFixed(2)} MB -> ${(gzExe.length / 1024 / 1024).toFixed(2)} MB (gzip)`
)

// Stamp current version from package.json into a build copy of CatHubInstaller.cs
const srcCs = readFileSync(resolve(root, 'installer/CatHubInstaller.cs'), 'utf8')
  .replace(/AssemblyVersion\("[^"]+"\)/, `AssemblyVersion("${assemblyVersion}")`)
  .replace(/AssemblyFileVersion\("[^"]+"\)/, `AssemblyFileVersion("${assemblyVersion}")`)
  .replace(/public const string AppVersion = "[^"]+";/, `public const string AppVersion = "${version}";`)
  .replace(/public const string PayloadSha256 = "[^"]*";/, `public const string PayloadSha256 = "${createHash('sha256').update(rawExe).digest('hex')}";`)

const stampedCsPath = join(outDir, 'CatHubInstaller.generated.cs')
writeFileSync(stampedCsPath, srcCs, 'utf8')

const outputExe = join(outDir, 'CatHub-Instalador.exe')
console.log(`Compilando instalador nativo do Windows -> ${outputExe}...`)

execFileSync(
  cscPath,
  [
    '/nologo',
    '/optimize+',
    '/target:winexe',
    '/platform:x64',
    `/win32icon:${iconPath}`,
    `/out:${outputExe}`,
    `/resource:${payloadGzPath},CatHub.exe.gz`,
    `/resource:${iconPath},icon.ico`,
    '/r:System.dll',
    '/r:System.Core.dll',
    '/r:System.Drawing.dll',
    '/r:System.Windows.Forms.dll',
    stampedCsPath
  ],
  { stdio: 'inherit' }
)

const sizeMb = (statSync(outputExe).size / 1024 / 1024).toFixed(2)
console.log(`Instalador gerado com sucesso: ${outputExe} (${sizeMb} MB)`)

if (process.argv.includes('--copy-desktop')) {
  const desktopDir = execFileSync(
    'powershell',
    ['-NoProfile', '-Command', "[Environment]::GetFolderPath('Desktop')"],
    { encoding: 'utf8' }
  ).trim()
  if (desktopDir && existsSync(desktopDir)) {
    const desktopDest = join(desktopDir, 'CatHub-Instalador.exe')
    copyFileSync(outputExe, desktopDest)
    console.log(`Copiado para a Área de Trabalho: ${desktopDest}`)
  }
}
