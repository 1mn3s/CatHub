import { chromium } from 'playwright'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { logoDataUrl } from './brand-image.mjs'

const root = resolve(import.meta.dirname, '..')
const outDir = resolve(root, 'play-store')
const shotsDir = resolve(outDir, 'screenshots')
mkdirSync(shotsDir, { recursive: true })

const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'))
const connectHtml = readFileSync(
  resolve(root, 'android/app/src/main/assets/connect.html'),
  'utf8'
).replace('src="logo.png"', `src="${logoDataUrl}"`)

const browser = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined
})

try {
  // 1. High-res 512x512 full-bleed app icon (Google Play applies its own squircle mask)
  const iconPage = await browser.newPage({
    viewport: { width: 512, height: 512 },
    deviceScaleFactor: 1
  })
  await iconPage.setContent(`<!doctype html>
    <html>
      <body style="margin:0;width:512px;height:512px;background:radial-gradient(circle at 50% 35%, #1d2438 0%, #090c14 100%);display:grid;place-items:center;overflow:hidden">
        <img src="${logoDataUrl}" style="width:410px;height:410px;object-fit:contain" />
      </body>
    </html>`)
  await iconPage.locator('img').evaluate((img) => img.decode())
  writeFileSync(resolve(outDir, 'icon-512.png'), await iconPage.screenshot({ type: 'png' }))
  await iconPage.close()

  // 2. Feature Graphic 1024x500 (required by Google Play Store listing)
  const featurePage = await browser.newPage({
    viewport: { width: 1024, height: 500 },
    deviceScaleFactor: 1
  })
  await featurePage.setContent(`<!doctype html>
    <html lang="pt-BR">
      <body style="margin:0;width:1024px;height:500px;font-family:Inter,system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:radial-gradient(circle at 18% 20%, #24305a 0%, #101626 48%, #090c14 100%);color:#eef2ff;display:flex;align-items:center;justify-content:space-between;padding:56px 68px;box-sizing:border-box;overflow:hidden;position:relative">
        <div style="position:absolute;right:-80px;bottom:-120px;width:440px;height:440px;border-radius:50%;background:radial-gradient(circle, rgba(124,140,255,0.28) 0%, rgba(124,140,255,0) 70%)"></div>
        <div style="max-width:600px;z-index:1">
          <div style="display:inline-flex;align-items:center;gap:8px;padding:7px 14px;border-radius:999px;background:rgba(124,140,255,0.16);border:1px solid rgba(124,140,255,0.38);color:#c7d2fe;font-size:15px;font-weight:600;margin-bottom:20px">
            Base pessoal de conhecimento e estudos · Self-Hosted
          </div>
          <h1 style="margin:0 0 14px;font-size:58px;line-height:1.06;letter-spacing:-0.03em;font-weight:800">CatHub</h1>
          <p style="margin:0 0 26px;font-size:21px;line-height:1.42;color:#b2bdd8">
            Notas, plano de estudos, flashcards SM-2, exercícios e IA local sincronizados com o seu próprio servidor.
          </p>
          <div style="display:flex;gap:10px;flex-wrap:wrap">
            <span style="padding:8px 14px;border-radius:10px;background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.12);font-size:14px;font-weight:600;color:#dbe4ff">Notas &amp; Grafo</span>
            <span style="padding:8px 14px;border-radius:10px;background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.12);font-size:14px;font-weight:600;color:#dbe4ff">Flashcards SM-2</span>
            <span style="padding:8px 14px;border-radius:10px;background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.12);font-size:14px;font-weight:600;color:#dbe4ff">100% Privado</span>
          </div>
        </div>
        <div style="width:248px;height:248px;border-radius:54px;background:radial-gradient(circle at 50% 35%, #1d253b 0%, #0b0e17 100%);border:1px solid rgba(124,140,255,0.35);box-shadow:0 28px 60px rgba(0,0,0,0.55);display:grid;place-items:center;padding:26px;box-sizing:border-box;z-index:1">
          <img src="${logoDataUrl}" style="width:100%;height:100%;object-fit:contain" />
        </div>
      </body>
    </html>`)
  await featurePage.locator('img').evaluate((img) => img.decode())
  writeFileSync(
    resolve(outDir, 'feature-graphic-1024x500.png'),
    await featurePage.screenshot({ type: 'png' })
  )
  await featurePage.close()

  const withMockBridge = (html, mock) => {
    const mockScript = `<script>
      window.CatHubMobile = {
        getAppVersion: () => ${JSON.stringify(mock.version)},
        isPlayStore: () => true,
        getSavedServerUrl: () => ${JSON.stringify(mock.savedUrl || '')},
        getRecentServersJson: () => ${JSON.stringify(JSON.stringify(mock.recent || []))},
        connectToServer: () => {},
        removeRecentServer: () => {},
        openServerPicker: () => {},
        openExternalUrl: () => {}
      };
    </script></head>`
    return html.replace('</head>', mockScript)
  }

  // 3. Phone screenshot 1 (1080x1920): Play Store connect screen
  const shot1 = await browser.newPage({
    viewport: { width: 360, height: 640 },
    deviceScaleFactor: 3
  })
  await shot1.setContent(withMockBridge(connectHtml, { version: pkg.version }))
  await shot1.locator('img').evaluate((img) => img.decode())
  writeFileSync(resolve(shotsDir, '01-connect.png'), await shot1.screenshot({ type: 'png' }))
  await shot1.close()

  // 4. Phone screenshot 2 (1080x1920): Connected / recent servers view
  const shot2 = await browser.newPage({
    viewport: { width: 360, height: 640 },
    deviceScaleFactor: 3
  })
  await shot2.setContent(
    withMockBridge(connectHtml, {
      version: pkg.version,
      savedUrl: 'https://estudos.meudominio.com',
      recent: ['https://estudos.meudominio.com', 'http://100.64.0.12:8787']
    })
  )
  await shot2.locator('img').evaluate((img) => img.decode())
  await shot2.evaluate((ver) => {
    const banner = document.getElementById('status-banner')
    if (banner) {
      banner.className = 'banner ok'
      banner.textContent = `Servidor encontrado! CatHub v${ver} (18 ms)`
    }
  }, pkg.version)
  writeFileSync(resolve(shotsDir, '02-connected.png'), await shot2.screenshot({ type: 'png' }))
  await shot2.close()

  console.log('Generated Google Play Store assets in play-store/')
} finally {
  await browser.close()
}
