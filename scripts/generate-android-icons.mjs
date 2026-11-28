import { chromium } from 'playwright'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const svgPath = resolve(root, 'web/public/favicon.svg')
const resDir = resolve(root, 'android/app/src/main/res')
const svg = readFileSync(svgPath, 'utf8')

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
    const page = await browser.newPage({
      viewport: { width: size, height: size },
      deviceScaleFactor: 1
    })
    await page.setContent(
      `<!doctype html><html><body style="margin:0;padding:0;width:${size}px;height:${size}px;overflow:hidden;background:#0c0f17;display:grid;place-items:center">${svg.replace(
        /width="64"\s+height="64"/,
        `width="${Math.round(size * 0.84)}" height="${Math.round(size * 0.84)}"`
      )}</body></html>`
    )
    const square = await page.screenshot({ type: 'png' })
    writeFileSync(resolve(outDir, 'ic_launcher.png'), square)

    await page.setContent(
      `<!doctype html><html><body style="margin:0;padding:0;width:${size}px;height:${size}px;overflow:hidden;background:transparent"><div style="width:${size}px;height:${size}px;border-radius:50%;overflow:hidden;background:#0c0f17;display:grid;place-items:center">${svg.replace(
        /width="64"\s+height="64"/,
        `width="${Math.round(size * 0.8)}" height="${Math.round(size * 0.8)}"`
      )}</div></body></html>`
    )
    const round = await page.screenshot({ type: 'png', omitBackground: true })
    writeFileSync(resolve(outDir, 'ic_launcher_round.png'), round)
    await page.close()
  }
  console.log('Generated Android launcher icons in android/app/src/main/res/mipmap-*')
} finally {
  await browser.close()
}
