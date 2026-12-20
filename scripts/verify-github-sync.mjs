import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { chromium } from 'playwright'

const root = mkdtempSync(join(tmpdir(), 'cathub-verify-github-sync-'))
const children = []

async function startNode(name, extraEnv = {}) {
  const dataDir = join(root, name, 'data')
  mkdirSync(dataDir, { recursive: true })
  const socket = createServer().listen(0, '127.0.0.1')
  await once(socket, 'listening')
  const port = socket.address().port
  await new Promise((r) => socket.close(r))
  const base = `http://127.0.0.1:${port}`
  const child = spawn(process.execPath, ['server/dist/index.js'], {
    env: {
      ...process.env,
      DATA_DIR: dataDir,
      UPLOAD_DIR: join(dataDir, 'uploads'),
      CATSTUDY_MODE: 'PERSONAL_LOCAL',
      CATSTUDY_LOCAL_OWNER_ID: '',
      HOST: '127.0.0.1',
      PORT: String(port),
      PUBLIC_ORIGIN: base,
      ...extraEnv
    },
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe']
  })
  children.push(child)
  let logs = ''
  child.stdout.on('data', (chunk) => {
    logs += chunk
  })
  child.stderr.on('data', (chunk) => {
    logs += chunk
  })
  for (let i = 0; i < 120; i++) {
    if (child.exitCode !== null) throw Error(logs)
    try {
      if ((await fetch(base + '/api/health')).ok) break
    } catch {}
    await new Promise((r) => setTimeout(r, 100))
  }
  const request = async (path, method = 'GET', body) => {
    const response = await fetch(base + '/api' + path, {
      method,
      headers: { origin: base, 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) })
    })
    const data = await response.json().catch(() => ({}))
    return { status: response.status, data }
  }
  return { base, request }
}

let browser
try {
  const ui = await startNode('ui', { CATHUB_GITHUB_CLIENT_ID: 'Iv1.testclientid' })
  // Legacy build/env identifiers are ignored. BYOA is configured per profile.
  assert.equal((await ui.request('/github-sync/status')).data.available,false)
  assert.equal((await ui.request('/github-sync/app','PUT',{clientId:'Iv1.testclientid',appSlug:'cathub-synthetic'})).status,200)

  // Verify legacy sync endpoints stay disabled by default
  const legacySync = await ui.request('/sync/now', 'POST', {})
  assert.equal(legacySync.status, 409)
  assert.equal(legacySync.data.code, 'LEGACY_SYNC_DISABLED')

  const statusRes = await ui.request('/github-sync/status')
  assert.equal(statusRes.status, 200)
  assert.equal(statusRes.data.available, true)
  assert.equal(statusRes.data.authenticated, false)

  browser = await chromium.launch()
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  const legacyApiCalls = []
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== ui.base) return route.abort()
    if (url.pathname.startsWith('/api/folder-sync/') || url.pathname.startsWith('/api/sync/')) {
      legacyApiCalls.push(url.pathname)
    }
    return route.continue()
  })

  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(15000)

  await page.goto(ui.base + '/#/library')
  await page.getByRole('button', { name: 'Configurações', exact: true }).click()
  await page.getByRole('button', { name: 'Sincronização', exact: true }).click()

  const panel = page.locator('.ghs-panel')
  await panel.getByRole('heading', { name: 'GitHub Sync', exact:true }).waitFor()
  await panel.getByRole('button', { name: 'Configurar GitHub Sync', exact: true }).waitFor()

  // Mobile layout check (resizing down while Sincronização is selected must keep it visible)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(150)
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    true
  )
  const syncTabBox = await page.locator('.usm-nav-item.active').boundingBox()
  assert.ok(
    syncTabBox && syncTabBox.x >= 0 && syncTabBox.x + syncTabBox.width <= 392,
    `Selected Sincronização tab must stay visible after resize (got ${JSON.stringify(syncTabBox)})`
  )

  assert.deepEqual(legacyApiCalls, [])
  // Synthetic first setup; no request is sent to GitHub.
  let connected=false, imageConfig=false, syncRequests=0
  const preview={empty:true,compatible:true,localNotes:0,remoteNotes:0,conflicts:0,warnings:[]}
  const setupStatus={...statusRes.data,authenticated:true,username:'synthetic-owner'}
  await context.route('**/api/github-sync/**',async route=>{
    const path=new URL(route.request().url()).pathname.split('/github-sync')[1]
    let data={ok:true}
    if(path==='/status') data={...setupStatus,connected,repository:connected?'synthetic-owner/notes':null,state:connected?'idle':'disconnected'}
    else if(path==='/app') data=route.request().method()==='GET'?setupStatus.setup:{ok:true,changed:false,setup:setupStatus.setup,reauthorizationRequired:false}
    else if(path==='/repositories') data={canCreate:false,repositories:[{fullName:'synthetic-owner/notes',private:true,defaultBranch:'main'}]}
    else if(path==='/preview') data=preview
    else if(path==='/test-connection') data={ok:true,repository:'synthetic-owner/notes',repositoryId:'201',private:true,branch:'main',permissions:{contents:'write',metadata:'read'},writeTestPerformed:false,preview}
    else if(path==='/profiles') data={activeProfileId:'synthetic-local',profiles:[]}
    else if(path==='/config') imageConfig=true
    else if(path==='/connect') {assert.equal(imageConfig,true); assert.equal(route.request().postDataJSON().repository,'synthetic-owner/notes'); connected=true}
    else if(path==='/now') syncRequests++
    else throw Error(`Unexpected setup API ${path}`)
    await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(data)})
  })
  await page.setViewportSize({width:1280,height:900})
  await page.reload()
  await page.getByRole('button',{name:'Configurações',exact:true}).click()
  await page.getByRole('button',{name:'Sincronização',exact:true}).click()
  await panel.getByRole('button',{name:'Configurar GitHub Sync',exact:true}).click()
  await panel.getByRole('button',{name:/Configurar pela primeira vez/}).click()
  await panel.getByRole('button',{name:'Já criei o GitHub App',exact:true}).click()
  await panel.getByLabel('Client ID do GitHub App',{exact:true}).fill('Iv1.testclientid')
  await panel.getByLabel('GitHub App Slug (ou cole a URL do App)',{exact:true}).fill('https://github.com/apps/cathub-synthetic')
  await panel.getByRole('button',{name:'Salvar e continuar',exact:true}).click()
  await panel.getByRole('button',{name:'Continuar para instalação',exact:true}).click()
  assert.equal(await panel.getByRole('link',{name:'Instalar GitHub App (cathub-synthetic)',exact:true}).getAttribute('href'),setupStatus.setup.installationUrl)
  await panel.getByRole('button',{name:'Continuar para autenticação',exact:true}).click()
  await panel.getByRole('button',{name:'Selecionar repositório',exact:true}).click()
  await panel.getByRole('option',{name:/notes.*synthetic-owner/}).click()
  await panel.getByRole('button',{name:'Revisar e testar conexão',exact:true}).click()
  await panel.getByRole('button',{name:'Ativar sincronização',exact:true}).click()
  await panel.getByRole('button',{name:'Sincronizar agora',exact:true}).waitFor()
  assert.equal(syncRequests,0)
  await panel.getByRole('button',{name:'Sincronizar agora',exact:true}).click()
  await page.waitForTimeout(100)
  assert.equal(syncRequests,1)
  assert.deepEqual(errors, [])
  console.log('verify-github-sync passed')
} finally {
  if (browser) await browser.close()
  for (const child of children) {
    if (child.exitCode === null) {
      const exited = once(child, 'exit')
      child.kill()
      await exited
    }
  }
  assert.ok(resolve(root).startsWith(resolve(tmpdir()) + sep))
  rmSync(root, { recursive: true, force: true })
}
