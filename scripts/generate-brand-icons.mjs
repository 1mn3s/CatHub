import { chromium } from 'playwright'
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { renderBrandIcon } from './brand-image.mjs'

const root = resolve(import.meta.dirname, '..')
const publicDir = resolve(root, 'web/public')
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined })
try {
  for (const [name, size, padding] of [
    ['favicon.png', 64, 0], ['apple-touch-icon.png', 180, 0],
    ['icon-192.png', 192, 0], ['icon-512.png', 512, 0],
    ['icon-maskable-512.png', 512, 0.16]
  ]) {
    writeFileSync(resolve(publicDir, name), await renderBrandIcon(browser, size, { padding }))
  }
  // Preserve compatibility with older bookmarks requesting the SVG favicon.
  const logoDataUrl = `data:image/png;base64,${readFileSync(resolve(publicDir, 'favicon.png')).toString('base64')}`
  writeFileSync(resolve(publicDir, 'favicon.svg'), `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><rect width="64" height="64" fill="#000"/><image href="${logoDataUrl}" width="64" height="64" preserveAspectRatio="xMidYMid meet"/></svg>\n`)
  for (const name of ['logo.png', 'favicon.png', 'apple-touch-icon.png']) {
    copyFileSync(resolve(publicDir, name), resolve(root, 'portal', name))
  }
  copyFileSync(resolve(publicDir, 'icon-192.png'), resolve(root, 'android/app/src/main/assets/logo.png'))
  console.log('Generated web, PWA, portal and Android connection branding.')
} finally {
  await browser.close()
}
