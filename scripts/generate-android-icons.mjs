import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { renderBrandIcon } from './brand-image.mjs'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const resDir = resolve(root, 'android/app/src/main/res')

const densities = [
  { folder: 'mipmap-mdpi', size: 48 },
  { folder: 'mipmap-hdpi', size: 72 },
  { folder: 'mipmap-xhdpi', size: 96 },
  { folder: 'mipmap-xxhdpi', size: 144 },
  { folder: 'mipmap-xxxhdpi', size: 192 }
]

const browser = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined
})

try {
  for (const { folder, size } of densities) {
    const outDir = resolve(resDir, folder)
    mkdirSync(outDir, { recursive: true })
    const square = await renderBrandIcon(browser, size, { padding: 0.08 })
    writeFileSync(resolve(outDir, 'ic_launcher.png'), square)

    const round = await renderBrandIcon(browser, size, { round: true, padding: 0.16 })
    writeFileSync(resolve(outDir, 'ic_launcher_round.png'), round)
  }
  console.log('Generated Android launcher icons in android/app/src/main/res/mipmap-*')
} finally {
  await browser.close()
}
