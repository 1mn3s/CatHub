import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { cpSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { chromium } from 'playwright'

const root = mkdtempSync(join(tmpdir(), 'cathub-verify-capture-'))
const children = []

async function startNode(name) {
  const dataDir = join(root, name, 'data')
  const parent = join(root, name, 'drive')
  mkdirSync(dataDir, { recursive: true })
  mkdirSync(parent, { recursive: true })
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
      CATHUB_FOLDER_SYNC_INTERVAL_MS: '800',
      HOST: '127.0.0.1',
      PORT: String(port),
      PUBLIC_ORIGIN: base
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
  return { base, parent, folder: join(parent, 'CatHub Notas'), request }
}

function copyFolder(from, to) {
  cpSync(from.folder, to.folder, { recursive: true, force: false })
}

const doc = (text) => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }]
})


let browser
try {
  const ui = await startNode('capture')
  browser = await chromium.launch()
  const context = await browser.newContext({viewport:{width:1280,height:900}})
  await context.addInitScript(() => {
    if(!localStorage.getItem('review.initialized')) {
      localStorage.setItem('review.initialized','1')
      localStorage.setItem('review.queue',JSON.stringify([
        {id:'offline-good',title:'Offline good',body:'First note',tags:['first'],updatedAt:'1'},
        {id:'offline-retry',title:'Offline retry',body:'Second note',tags:[null],updatedAt:'2'}
      ]))
    }
    window.CatHubMobile={
      getOfflineNotesJson:()=>localStorage.getItem('review.queue'),
      acknowledgeOfflineNote:(id,version)=>{
        const queue=JSON.parse(localStorage.getItem('review.queue'))
        localStorage.setItem('review.queue',JSON.stringify(queue.filter(n=>n.id!==id||n.updatedAt!==version)))
      }
    }
  })
  const page=await context.newPage(),errors=[]
  page.setDefaultTimeout(15000)
  page.on('pageerror',e=>errors.push(e.message))
  await page.goto(ui.base+'/#/library')
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('review.queue')).length===1)
  let pages=(await ui.request('/pages')).data.pages
  assert.equal(pages.filter(p=>p.title==='Offline good').length,1)
  await page.evaluate(()=>{const q=JSON.parse(localStorage.getItem('review.queue'));q[0].tags=['retry'];localStorage.setItem('review.queue',JSON.stringify(q));window.dispatchEvent(new Event('online'))})
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('review.queue')).length===0)
  await page.reload()
  await page.getByRole('button',{name:'Configurações',exact:true}).waitFor()
  for(const title of ['Captura um','Captura dois']) {
    await page.keyboard.press('Alt+Shift+n')
    const dialog=page.getByRole('dialog',{name:'Captura rápida',exact:true})
    await dialog.waitFor()
    await dialog.getByLabel('Título (opcional)',{exact:true}).fill(title)
    await dialog.getByLabel('Texto ou anotação',{exact:true}).fill('Conteúdo capturado')
    await dialog.getByRole('button',{name:'Salvar na Caixa de entrada',exact:true}).click()
    await dialog.waitFor({state:'hidden'})
  }
  pages=(await ui.request('/pages')).data.pages
  const metadata=(await ui.request('/workspace/library')).data
  const inboxes=pages.filter(p=>p.title==='Caixa de entrada'&&metadata[p.id]?.kind==='folder')
  assert.equal(inboxes.length,1)
  assert.equal(pages.filter(p=>p.parentId===inboxes[0].id).length,2)
  assert.equal(pages.filter(p=>p.title==='Offline good').length,1)
  assert.equal(pages.filter(p=>p.title==='Offline retry').length,1)
  assert.deepEqual(errors,[])
  await context.close()
  // The Android asset is exercised with the same bridge contract as the APK.
  const offlineContext=await browser.newContext()
  await offlineContext.addInitScript(()=>{
    window.__notes=[]
    window.CatHubMobile={getOfflineNotesJson:()=>JSON.stringify(window.__notes),saveOfflineNotesJson:json=>{window.__notes=JSON.parse(json)},openServerPicker:()=>{}}
  })
  const offline=await offlineContext.newPage()
  await offline.goto('file:///'+resolve('android/app/src/main/assets/offline-editor.html').replaceAll('\\','/'))
  await offline.locator('#note-title').fill('Pending input')
  await offline.locator('#note-body').fill('Preserved before the debounce fires')
  await offline.locator('#new-btn').click()
  const drafts=await offline.evaluate(()=>window.__notes)
  assert.equal(drafts.length,1);assert.equal(drafts[0].body,'Preserved before the debounce fires')
  await offlineContext.close()
  console.log('Capture OK: reusable inbox, partial offline retry, stable IDs/tags and Android draft flush.')
} finally {
  if(browser) await browser.close()
  for(const child of children) if(child.exitCode===null){const done=once(child,'exit');child.kill();await done}
  assert.ok(resolve(root).startsWith(resolve(tmpdir())+sep));rmSync(root,{recursive:true,force:true})
}
