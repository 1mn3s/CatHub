import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { renderBrandIcon } from './brand-image.mjs'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const iconsDir = resolve(root, 'src-tauri/icons')
mkdirSync(iconsDir, { recursive: true })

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
    // Transparent corner pixels preserve the RGBA channel required by Tauri.
    const png = await renderBrandIcon(browser, size, { cornerRadius: 1 })
    if (png[25] !== 6) throw new Error(`Desktop icon ${size}px must be an RGBA PNG`)
    entries.push({ size, png })
    if (size === 32) writeFileSync(resolve(iconsDir, '32x32.png'), png)
    if (size === 128) writeFileSync(resolve(iconsDir, '128x128.png'), png)
    if (size === 256) {
      writeFileSync(resolve(iconsDir, '128x128@2x.png'), png)
      writeFileSync(resolve(iconsDir, 'icon.png'), png)
    }
  }
  writeFileSync(resolve(iconsDir, 'icon.ico'), buildIco(entries))
  console.log('Generated desktop icons in src-tauri/icons/')
} finally {
  await browser.close()
}
