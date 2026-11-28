import { chromium } from 'playwright'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const svgPath = resolve(root, 'web/public/favicon.svg')
const iconsDir = resolve(root, 'src-tauri/icons')
mkdirSync(iconsDir, { recursive: true })

const svg = readFileSync(svgPath, 'utf8')
const sizes = [16, 32, 48, 128, 256]

function buildIco(entries) {
  const headerSize = 6
  const dirEntrySize = 16
  let offset = headerSize + dirEntrySize * entries.length
  const buffers = []

  const header = Buffer.alloc(headerSize)
  header.writeUInt16LE(0, 0) // reserved
  header.writeUInt16LE(1, 2) // icon type
  header.writeUInt16LE(entries.length, 4)
  buffers.push(header)

  for (const { size, png } of entries) {
    const dir = Buffer.alloc(dirEntrySize)
    dir.writeUInt8(size >= 256 ? 0 : size, 0)
    dir.writeUInt8(size >= 256 ? 0 : size, 1)
    dir.writeUInt8(0, 2) // palette
    dir.writeUInt8(0, 3) // reserved
    dir.writeUInt16LE(1, 4) // color planes
    dir.writeUInt16LE(32, 6) // bits per pixel
    dir.writeUInt32LE(png.length, 8)
    dir.writeUInt32LE(offset, 12)
    buffers.push(dir)
    offset += png.length
  }

  for (const { png } of entries) buffers.push(png)
  return Buffer.concat(buffers)
}

const browser = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined
})

try {
  const entries = []
  for (const size of sizes) {
    const page = await browser.newPage({
      viewport: { width: size, height: size },
      deviceScaleFactor: 1
    })
    await page.setContent(
      `<!doctype html><html><body style="margin:0;padding:0;width:${size}px;height:${size}px;overflow:hidden;background:transparent">${svg.replace(/width="64"\s+height="64"/, `width="${size}" height="${size}"`)}</body></html>`
    )
    const png = await page.screenshot({ type: 'png', omitBackground: true })
    entries.push({ size, png })
    if (size === 32) writeFileSync(resolve(iconsDir, '32x32.png'), png)
    if (size === 128) writeFileSync(resolve(iconsDir, '128x128.png'), png)
    if (size === 256) {
      writeFileSync(resolve(iconsDir, '128x128@2x.png'), png)
      writeFileSync(resolve(iconsDir, 'icon.png'), png)
    }
    await page.close()
  }
  writeFileSync(resolve(iconsDir, 'icon.ico'), buildIco(entries))
  console.log('Generated desktop icons in src-tauri/icons/')
} finally {
  await browser.close()
}
