// Isolated backend test device. Every outgoing request is handled by the parent
// in-memory GitHub simulator; this fixture never opens a network connection.
import { mkdirSync, writeFileSync, openSync, ftruncateSync, closeSync } from 'node:fs'
import { join } from 'node:path'
let seq = 0
const intervals = new Set()
const systemSetInterval = globalThis.setInterval, systemClearInterval = globalThis.clearInterval
globalThis.setInterval = (...args) => { const timer = systemSetInterval(...args); intervals.add(timer); return timer }
globalThis.clearInterval = timer => { intervals.delete(timer); systemClearInterval(timer) }
const pending = new Map()
globalThis.fetch = (url, init = {}) => new Promise((resolve, reject) => {
  const requestId = ++seq
  const abort = () => { pending.delete(requestId); reject(new DOMException('Aborted', 'AbortError')) }
  if (init.signal?.aborted) return abort()
  init.signal?.addEventListener('abort', abort, { once: true })
  pending.set(requestId, data => { init.signal?.removeEventListener('abort', abort); resolve(new Response(data.body, { status: data.status, headers: data.headers })) })
  process.send({ fetch: requestId, url: String(url), method: init.method || 'GET', body: init.body ? String(init.body) : null, authorization: new Headers(init.headers).get('Authorization') })
})
const { db, closeDb, enableOfflineVault, lockOfflineVault, unlockOfflineVault } = await import('../src/persistence/connection.ts')
const { offlineVault } = await import('../src/persistence/vault-crypto.ts')
const { githubSync } = await import('../src/modules/github-sync/service.ts')
const { githubSyncRoutes } = await import('../src/modules/github-sync/routes.ts')
const { syncRoutes } = await import('../src/modules/sync/routes.ts')
const { ensureFolderAutoSyncSchedule } = await import('../src/modules/sync/folder-sync.ts')
const { Hono } = await import('hono')
const { AppError } = await import('../src/http/errors.ts')
const { upsertPageExact, recordTombstone } = await import('../src/modules/sync/repository.ts')
const { getPage, deletePageRow } = await import('../src/modules/library/repository.ts')
const { workspaceServiceFor } = await import('../src/modules/local-workspace/routes.ts')
const { insertUpload, findUpload } = await import('../src/modules/uploads/repository.ts')
const { selectedProfile } = await import('../src/modules/github-sync/accounts.ts')
const rootUid = 'synthetic-test-user'
let uid = rootUid
db.prepare('INSERT OR IGNORE INTO users(id,username,password_hash,created_at) VALUES(?,?,?,?)').run(uid, uid, 'not-a-real-password', new Date().toISOString())
const app = new Hono()
app.onError((error,c)=>error instanceof AppError?c.json({error:error.message,...error.details},error.status):c.json({error:'Synthetic device error'},500))
app.use('*', async (c, next) => { if (!offlineVault.locked) uid = selectedProfile(rootUid); c.set('userId', uid); await next() })
app.route('/api', githubSyncRoutes())
app.route('/api', syncRoutes())
const actualNow = Date.now
let fullApp
let offset = 0
Date.now = () => actualNow() + offset
process.on('message', async message => {
  if ('response' in message) { pending.get(message.response)?.(message); pending.delete(message.response); return }
  const { rpc, action, data = {} } = message
  if (!offlineVault.locked) uid = selectedProfile(rootUid)
  try {
    let result
    if (action === 'fullRequest') {
      if (!fullApp) { const {createApp}=await import('../src/app.ts'); fullApp=createApp() }
      const {config}=await import('../src/config.ts')
      const base=`http://127.0.0.1:${config.port}`
      const response=await fullApp.request(base+'/api'+data.path,{method:data.method||'GET',headers:{host:`127.0.0.1:${config.port}`,origin:base,'content-type':'application/json',...(data.profile?{'X-CatHub-Profile':data.profile}:{})},...(data.body?{body:JSON.stringify(data.body)}:{})},{incoming:{socket:{remoteAddress:'127.0.0.1'}}})
      result={status:response.status,data:await response.json(),profile:response.headers.get('X-CatHub-Profile')}
    } else if (action === 'request') {
      const response = await app.request(`http://localhost/api/github-sync${data.path}`, { method: data.method || 'GET', headers: { 'content-type': 'application/json' }, ...(data.body === undefined ? {} : { body: JSON.stringify(data.body) }) })
      result = { status: response.status, data: await response.json() }
    } else if (action === 'tick') { offset += data.ms; result = true }
    else if (action === 'legacyRequest') {
      const response=await app.request(`http://localhost/api/sync${data.path}`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(data.body||{})})
      result={status:response.status,data:await response.json()}
    }
    else if (action === 'legacyFlag') {process.env.CATHUB_ENABLE_LEGACY_SYNC=data.enabled?'1':'0';result=true}
    else if (action === 'appConfig') { result = await githubSync.configureApp(uid,data.clientId ? {clientId:data.clientId,appSlug:data.appSlug || 'cathub-synthetic'} : null) }
    else if (action === 'wait') { await githubSync.wait(uid); result = await githubSync.status(uid) }
    else if (action === 'metadata') result = await workspaceServiceFor(uid).library()
    else if (action === 'uploadExists') result = Boolean(findUpload(data.id, uid))
    else if (action === 'failMetadataOnce') {
      const svc=workspaceServiceFor(uid), original=svc.library.bind(svc)
      svc.library=async input=>{if(input!==undefined){svc.library=original;throw Error('Synthetic metadata interruption')}return original(input)}
      result=true
    }
    else if (action === 'revision') { const page=getPage(data.id,uid); const {insertPageRevision}=await import('../src/modules/library/repository.ts'); insertPageRevision({id:'revision-'+data.id,page_id:data.id,user_id:uid,title:page.title,content_json:page.content_json,plain_text:page.plain_text,reason:'test',created_at:new Date().toISOString()}); result=true }
    else if (action === 'profile') result = {uid, config: db.prepare('SELECT * FROM github_sync_config WHERE user_id=?').get(uid), pages: db.prepare('SELECT id,title FROM pages WHERE user_id=?').all(uid), policies: db.prepare('SELECT * FROM github_sync_policies WHERE user_id=?').all(uid), conflicts: db.prepare('SELECT * FROM github_sync_conflicts WHERE user_id=?').all(uid), history: db.prepare('SELECT * FROM note_snapshots WHERE user_id=?').all(uid), exports: db.prepare('SELECT * FROM github_sync_exports WHERE user_id=?').all(uid) }
    else if (action === 'memory') result = { ...process.memoryUsage(), maxRSS: process.resourceUsage().maxRSS }
    else if (action === 'benchScan') {
      globalThis.gc?.()
      const before = { ...process.memoryUsage(), maxRSS: process.resourceUsage().maxRSS }
      const {LocalLibrary}=await import('../src/modules/github-sync/repository.ts')
      const {defaults}=await import('../src/modules/github-sync/types.ts')
      const library=new LocalLibrary(uid,'11111111-1111-4111-8111-111111111111',defaults,'synthetic-benchmark')
      const started=performance.now()
      const scan=await library.scan(()=>{})
      const elapsedMs=performance.now()-started
      const after={...process.memoryUsage(),maxRSS:process.resourceUsage().maxRSS}
      globalThis.gc?.()
      result={before,after,retained:process.memoryUsage(),elapsedMs,notes:scan.notes.size,issues:scan.issues?.size || 0}
    }
    else if (action === 'interruptScan') {
      const {LocalLibrary}=await import('../src/modules/github-sync/repository.ts')
      const {defaults}=await import('../src/modules/github-sync/types.ts')
      const library=new LocalLibrary(uid,'11111111-1111-4111-8111-111111111111',defaults,'synthetic-interruption')
      let checks=0
      try {await library.scan(()=>{if(++checks===3)throw new DOMException('Synthetic interruption','AbortError')})}
      catch(error){if(error.name!=='AbortError')throw error}
      result={checks}
    }
    else if (action === 'seedSynthetic') {
      const old = getPage(data.id, uid), timestamp = new Date().toISOString()
      let content
      if (data.kind === 'images') {
        const bytes = Buffer.alloc(data.size, 7)
        Buffer.from([137,80,78,71,13,10,26,10]).copy(bytes)
        const src = `data:image/png;base64,${bytes.toString('base64')}`
        content = { type: 'doc', content: Array.from({length:data.count || 2}, () => ({type:'image',attrs:{src}})) }
      } else if (data.kind === 'deep') {
        content = {type:'doc',content:[]}
        let node=content
        for (let i=0;i<120;i++) {node.content=[{type:'paragraph',content:[]}];node=node.content[0]}
      } else content = { type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'texto '.repeat(Math.ceil(data.size / 6)).slice(0,data.size)}]}] }
      upsertPageExact({id:data.id,user_id:uid,parent_id:data.parentId || null,title:data.title || 'Synthetic large note',content_json:JSON.stringify(content),plain_text:'',tags_json:'[]',pinned:0,created_at:old?.created_at || timestamp,updated_at:timestamp})
      result=true
    }
    else if (action === 'seed') {
      const old = getPage(data.id, uid), timestamp = new Date().toISOString()
      upsertPageExact({ id: data.id, user_id: uid, parent_id: data.parentId || null, title: data.title || 'Synthetic note', content_json: JSON.stringify(data.content || { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: data.text || 'Synthetic test content' }] }] }), plain_text: data.text || '', tags_json: '[]', pinned: 0, created_at: old?.created_at || timestamp, updated_at: timestamp })
      if (data.meta) await workspaceServiceFor(uid).library({ id: data.id, ...data.meta })
      result = true
    } else if (action === 'page') result = getPage(data.id, uid) || null
    else if (action === 'delete') { deletePageRow(data.id, uid); recordTombstone(uid, 'page', data.id, new Date().toISOString()); result = true }
    else if (action === 'asset') { result = await workspaceServiceFor(uid).importAsset(data.id, data.name, Buffer.from(data.base64, 'base64')) }
    else if (action === 'upload') {
      const filename = `${data.id}.png`, directory = process.env.UPLOAD_DIR
      mkdirSync(directory, { recursive: true })
      if (data.sparseSize) { const fd = openSync(join(directory, filename), 'w'); ftruncateSync(fd, data.sparseSize); closeSync(fd) }
      else writeFileSync(join(directory, filename), Buffer.from(data.base64, 'base64'))
      insertUpload({ id: data.id, user_id: uid, original_name: data.name, stored_name: filename, mime: data.mime, size: data.sparseSize || Buffer.from(data.base64, 'base64').length, created_at: new Date().toISOString() }); result = true
    } else if (action === 'legacy') {
      db.prepare("INSERT OR IGNORE INTO folder_sync_config(user_id,target_dir,workspace_id,device_id) VALUES(?,?,?,?)").run(uid, 'synthetic-legacy-directory', '11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222')
      ensureFolderAutoSyncSchedule(uid)
      result = { ...db.prepare('SELECT * FROM folder_sync_config WHERE user_id=?').get(uid), activeIntervals: intervals.size }
    } else if (action === 'timers') result = githubSync.activeTimers()
    else if (action === 'startAndCheckTimers') {
      githubSync.start(uid)
      const timersDuringRun = githubSync.activeTimers()
      await githubSync.wait(uid)
      result = { timersDuringRun, timersAfterRun: githubSync.activeTimers(), status: await githubSync.status(uid) }
    } else if (action === 'saveDraft') {
      const page = getPage(data.id, uid)
      db.prepare('INSERT OR REPLACE INTO local_page_drafts(user_id,page_id,writer,revision,base_version,patch,saved_at) VALUES(?,?,?,?,?,?,?)')
        .run(uid, data.id, data.writer || 'w1', data.revision || 1, page?.version ?? 1, JSON.stringify(data.patch || { title: 'Draft' }), Date.now())
      result = { baseVersion: page?.version ?? 1 }
    } else if (action === 'hasDraft') {
      result = Boolean(db.prepare('SELECT 1 FROM local_page_drafts WHERE user_id=? AND page_id=? LIMIT 1').get(uid, data.id))
    } else if (action === 'clearDrafts') {
      db.prepare('DELETE FROM local_page_drafts WHERE user_id=?').run(uid)
      result = true
    } else if (action === 'syncWithLag') {
      const { monitorEventLoopDelay } = await import('node:perf_hooks')
      const h = monitorEventLoopDelay({ resolution: 10 })
      h.enable()
      const t0 = performance.now()
      githubSync.start(uid)
      await githubSync.wait(uid)
      const elapsedMs = performance.now() - t0
      h.disable()
      result = { status: await githubSync.status(uid), elapsedMs, maxLagMs: h.max / 1e6, p95LagMs: h.percentile(95) / 1e6, meanLagMs: h.mean / 1e6 }
    } else if (action === 'lock') { enableOfflineVault('synthetic-test-master-password'); lockOfflineVault(); result = true }
    else if (action === 'unlock') { unlockOfflineVault('synthetic-test-master-password'); result = true }
    else if (action === 'stop') { githubSync.stop(); closeDb(); process.send({ rpc, result: true }); process.disconnect(); return }
    else throw new Error(`Unknown action ${action}`)
    process.send({ rpc, result })
  } catch (error) { process.send({ rpc, error: { message: error.message, code: error.code } }) }
})
process.send({ ready: true })
