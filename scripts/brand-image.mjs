import { readFileSync } from 'node:fs'

// Keep all platform icons derived from the original, unmodified artwork.
const source = readFileSync(new URL('../web/public/logo.png', import.meta.url))
export const logoDataUrl = `data:image/png;base64,${source.toString('base64')}`

export async function renderBrandIcon(browser, size, { round = false, padding = 0.06, cornerRadius = 0 } = {}) {
  const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 })
  try {
    const rad = round ? '50%' : cornerRadius > 0 ? `${cornerRadius}px` : `${Math.round(size * 0.2)}px`
    await page.setContent(`<!doctype html><html><body style="margin:0;background:transparent"><div style="width:${size}px;height:${size}px;box-sizing:border-box;padding:${Math.round(padding * size)}px;background:radial-gradient(circle at 50% 35%, #171c26 0%, #090b10 100%);border-radius:${rad};overflow:hidden;display:grid;place-items:center"><img src="${logoDataUrl}" style="width:100%;height:100%;object-fit:contain;min-height:0;min-width:0" /></div></body></html>`)
    await page.locator('img').evaluate(img => img.decode())
    return await page.screenshot({ type: 'png', omitBackground: true })
  } finally {
    await page.close()
  }
}
