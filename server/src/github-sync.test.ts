import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { spawn, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, mkdirSync, rmSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { recordHash } from './modules/sync/folder-model.js'
import { sanitize, allowedImage } from './modules/github-sync/attachment-policy.js'
import { defaults, type Manifest } from './modules/github-sync/types.js'
import { validateManifest, validateRemoteOperation } from './modules/github-sync/transport.js'
import { GitHubClient } from './modules/github-sync/github-client.js'
import { checkLocalJson } from './modules/github-sync/json-budget.js'

const png = Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]), Buffer.alloc(24)])
class FakeGitHub {
  accountId=101; login='test'; repository='test/vault'; repositoryId=201; token='synthetic-access-token'; selection='selected'; appSlug='cathub-synthetic'; contentsPermission='write'; pushPermission=true
  head: string | null = null
  blobs = new Map<string,Buffer>(); trees = new Map<string,Map<string,string>>()
  commits = new Map<string,{ tree: string; parents: string[] }>()
  privateRepo = true; offline = false; expired = false; rateLimit = false
  race = false; delay = false; poll = 'authorized'; tokenLifetime = 3600; refreshes = 0
  deviceError = ''
  appClientId='Iv1.syntheticclient'; appOwnerId: number | null=null
  blobWrites=0; rateLimitAfterBlobs: number | null=null; loseRefConfirmation=false; lostRef=false
  requests: { url: string; method: string; body: string | null }[] = []
  newSha() { return createHash('sha1').update(randomUUID()).digest('hex') }
  blob(bytes: Buffer) { const sha = createHash('sha1').update(bytes).digest('hex'); this.blobs.set(sha, bytes); return sha }
  tree(files: Map<string,string>) { const sha = this.newSha(); this.trees.set(sha, files); return sha }
  commit(tree: string, parents: string[]) { const sha = this.newSha(); this.commits.set(sha, { tree, parents }); this.head = sha; return sha }
  files() { return this.head ? this.trees.get(this.commits.get(this.head)!.tree)! : new Map<string,string>() }
  manifest() { return JSON.parse(this.blobs.get(this.files().get('cathub/manifest.json')!)!.toString()) as Manifest }
  edit(id: string, text: string, deleted = false, meta?: {kind: string; icon: string}) {
    const files = new Map(this.files()), m = this.manifest(), entry = m.notes[id]
    const op = JSON.parse(this.blobs.get(files.get(entry.path)!)!.toString())
    op.id = randomUUID(); op.at = new Date().toISOString()
    op.record = deleted ? { kind: 'deleted', id, deletedAt: op.at } : { ...op.record, page: { ...op.record.page, title: text, content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] } } }
    if (meta && !deleted) op.record.meta=meta
    op.hash = recordHash(op.record)
    m.notes[id] = { ...entry, revision: op.id, hash: op.hash, deleted }
    files.set(entry.path, this.blob(Buffer.from(JSON.stringify(op))))
    files.set('cathub/manifest.json', this.blob(Buffer.from(JSON.stringify(m))))
    this.commit(this.tree(files), [this.head!])
  }
  response(status: number, value: unknown, headers: Record<string,string> = {}) { return { status, body: JSON.stringify(value), headers: { 'content-type': 'application/json', ...headers } } }
  async handle(request: any) {
    this.requests.push(request)
    if (this.delay) await new Promise(r => setTimeout(r, 300))
    if (this.offline) return this.response(503, { message: 'secret remote detail must not leak' })
    const url = new URL(request.url), path = url.pathname, method = request.method, body = request.body ? (url.hostname === 'github.com' ? Object.fromEntries(new URLSearchParams(request.body)) : JSON.parse(request.body)) : {}
    if (path === '/login/device/code') return this.response(200, this.deviceError ? {error:this.deviceError} : { device_code: 'fake-device-code-never-expose', user_code: 'TEST-CODE', verification_uri: 'https://github.com/login/device', expires_in: 900, interval: 5 })
    if (path === '/login/oauth/access_token') {
      if (body.grant_type === 'refresh_token') this.refreshes++
      if (this.poll !== 'authorized') return this.response(200, { error: this.poll })
      return this.response(200, { access_token: this.token, refresh_token: 'synthetic-refresh-token', expires_in: this.tokenLifetime, refresh_token_expires_in: 1000000 })
    }
    if (this.rateLimitAfterBlobs!==null && this.blobWrites>=this.rateLimitAfterBlobs) this.rateLimit=true
    if (this.expired) return this.response(401, { message: 'synthetic-access-token' })
    if (this.rateLimit) return this.response(429, {}, { 'retry-after': '60' })
    if (path === '/user') return this.response(200, { id: this.accountId, login: this.login })
    if (path === `/apps/${this.appSlug}`) return this.response(200,{slug:this.appSlug,client_id:this.appClientId,owner:{id:this.appOwnerId || this.accountId},permissions:{contents:this.contentsPermission,metadata:'read'},events:[]})
    if (path === '/user/installations') return this.response(200, { installations: [{ id: 1, account: {id:this.accountId}, repository_selection:this.selection, app_slug:this.appSlug, permissions:{contents:this.contentsPermission,metadata:'read'} }] })
    if (path === '/user/installations/1/repositories') return this.response(200, { repositories: [{ id:this.repositoryId, owner:{id:this.accountId,login:this.login}, full_name: this.repository, private: this.privateRepo, default_branch: 'main' }] })
    const prefix = `/repos/${this.repository}`
    assert.ok(path.startsWith(prefix), `Unexpected mock URL ${path}`)
    const p = path.slice(prefix.length)
    if (!p) return this.response(200, { id:this.repositoryId, owner:{id:this.accountId,login:this.login}, full_name: this.repository, private: this.privateRepo, default_branch: 'main', permissions: { push: this.pushPermission } })
    if (p === '/branches') return this.response(200, this.head ? [{ name: 'main' }] : [])
    if (p === '/contents/cathub/manifest.json' && method === 'PUT') {
      if (this.head) return this.response(422, {})
      const file = this.blob(Buffer.from(body.content, 'base64')), tree = this.tree(new Map([['cathub/manifest.json', file]]))
      return this.response(201, { commit: { sha: this.commit(tree, []) } })
    }
    if (p.startsWith('/git/ref/heads/')) {if(this.lostRef){this.lostRef=false;return this.response(503,{})}return this.head ? this.response(200, { object: { sha: this.head } }) : this.response(409, {})}
    if (p === '/git/blobs' && method === 'POST') {this.blobWrites++;return this.response(201, { sha: this.blob(Buffer.from(body.content, body.encoding === 'base64' ? 'base64' : 'utf8')) })}
    if (p.startsWith('/git/blobs/')) { const bytes = this.blobs.get(p.split('/').pop()!)!; return this.response(200, { content: bytes.toString('base64'), size: bytes.length, encoding: 'base64' }) }
    if (p === '/git/trees' && method === 'POST') {
      if (!this.head) return this.response(409, {})
      const files = new Map<string,string>(body.base_tree ? this.trees.get(body.base_tree) : [])
      for (const f of body.tree) f.sha === null ? files.delete(f.path) : files.set(f.path, f.sha)
      return this.response(201, { sha: this.tree(files) })
    }
    if (p.startsWith('/git/trees/')) {
      const files = this.trees.get(p.split('/').pop()!)!
      return this.response(200, { truncated: false, tree: [...files].map(([path,sha]) => ({ path, sha, type: 'blob', mode: '100644', size: this.blobs.get(sha)!.length })) })
    }
    if (p === '/git/commits' && method === 'POST') { const sha = this.newSha(); this.commits.set(sha, { tree: body.tree, parents: body.parents }); return this.response(201, { sha }) }
    if (p.startsWith('/git/commits/')) return this.response(200, { tree: { sha: this.commits.get(p.split('/').pop()!)!.tree } })
    if (p.startsWith('/git/refs/heads/') && method === 'PATCH') {
      assert.equal(body.force, false)
      if (this.race) { this.race = false; this.commit(this.commits.get(this.head!)!.tree, [this.head!]); return this.response(422, {}) }
      if (this.commits.get(body.sha)!.parents[0] !== this.head) return this.response(422, {})
      this.head = body.sha
      if(this.loseRefConfirmation){this.loseRefConfirmation=false;this.lostRef=true}
      return this.response(200, { object: { sha: this.head } })
    }
    throw Error(`Unexpected mock endpoint ${method} ${p}`)
  }
}
type Device = Awaited<ReturnType<typeof startDevice>>
async function startDevice(root: string, name: string, remote: FakeGitHub, configure = true) {
  const dir = join(root, name), data = join(dir, 'data'); mkdirSync(data, { recursive: true })
  const child = spawn(process.execPath, ['--import','tsx','scripts/github-sync-test-device.mjs'], { cwd: resolve(import.meta.dirname,'..'), windowsHide: true,
    env: { ...process.env, CATSTUDY_MODE: 'PERSONAL_LOCAL', CATSTUDY_LOCAL_OWNER_ID:'synthetic-test-user', CATHUB_ENABLE_LEGACY_SYNC:'0', DATA_DIR: data, UPLOAD_DIR: join(data,'uploads'), CATHUB_GITHUB_SYNC_DIR: join(dir,'private'), CATHUB_GITHUB_CLIENT_ID: 'synthetic-client', CATHUB_GITHUB_SESSION_ONLY: '1' },
    stdio: ['ignore','pipe','pipe','ipc'] })
  let logs = '', seq = 0
  const pending = new Map<number,{resolve: (value:any)=>void; reject:(error: Error)=>void}>()
  child.stdout!.on('data', b => logs += b); child.stderr!.on('data', b => logs += b)
  let readyResolve: () => void, readyReject: (error:Error) => void
  const ready = new Promise<void>((res,rej) => { readyResolve = res; readyReject = rej })
  child.on('exit', code => { if (code !== 0) { const e = Error(`Device exited ${code}: ${logs}`); readyReject(e); for (const p of pending.values()) p.reject(e) } })
  child.on('message', async (m: any) => {
    if (m.ready) { readyResolve(); return }
    if (m.fetch) { const response = await remote.handle(m); if (child.connected) child.send({ response: m.fetch, ...response }); return }
    const p = pending.get(m.rpc); if (!p) return; pending.delete(m.rpc); m.error ? p.reject(Error(JSON.stringify(m.error))) : p.resolve(m.result)
  })
  await ready
  const rpc = (action: string, data?: unknown) => new Promise<any>((res,rej) => { const id = ++seq; pending.set(id, {resolve:res,reject:rej}); child.send({ rpc: id, action, data }) })
  const request = (path: string, method = 'GET', body?: unknown) => rpc('request', {path,method,body})
  if (configure && !(await request('/app')).data.configured) { const setup=await request('/app','PUT',{clientId:'Iv1.syntheticclient',appSlug:'cathub-synthetic'}); assert.equal(setup.status,200,JSON.stringify(setup)) }
  return { child, dir, rpc, request, logs: () => logs }
}
async function login(device: Device) {
  const start = await device.request('/auth/start','POST'); assert.equal(start.status,200)
  await device.rpc('tick', { ms: 6000 })
  const poll = await device.request(`/auth/status?sessionId=${start.data.sessionId}`); assert.equal(poll.data.state,'authorized')
  assert.ok(!JSON.stringify(poll).includes('token'))
}
async function sync(device: Device) { const start = await device.request('/now','POST'); assert.equal(start.status,200,JSON.stringify(start)); return device.rpc('wait') }

test('BYOA setup: clean install, validation, persistence, App changes, permissions and offline safety', {timeout:60000}, async t => {
  const root=mkdtempSync(join(tmpdir(),'cathub-byoa-')), remote=new FakeGitHub()
  let device=await startDevice(root,'desktop',remote,false)
  t.after(async()=>{ try {await device.rpc('stop'); await once(device.child,'exit')} finally {rmSync(root,{recursive:true,force:true})} })
  const app={clientId:'Iv1.syntheticclient',appSlug:'cathub-synthetic'}
  await t.test('clean install ignores global environment and remains usable offline without App settings',async()=>{
    const status=(await device.request('/status')).data
    assert.equal(status.available,false); assert.equal(status.authenticated,false); assert.equal(status.setup.mode,'byoa')
    assert.equal(status.setup.installationUrl,null)
    assert.equal(status.setup.createAppUrl,'https://github.com/settings/apps/new')
    assert.equal(status.setup.manageAppsUrl,'https://github.com/settings/apps')
    assert.equal(status.setup.createRepositoryUrl,'https://github.com/new')
    assert.equal((await device.request('/auth/start','POST')).data.code,'APP_NOT_CONFIGURED')
    assert.equal(remote.requests.length,0)
    remote.offline=true
    await device.rpc('seed',{id:'byoa-local-note',title:'Offline preserved'})
    await device.rpc('revision',{id:'byoa-local-note'})
    assert.equal((await device.rpc('page',{id:'byoa-local-note'})).title,'Offline preserved')
    remote.offline=false
  })
  await t.test('invalid Client IDs, slugs and secret-bearing input are rejected without requests or mutation',async()=>{
    for (const clientId of ['', '12345','ghp_not-a-client-id','https://github.com/apps/test','Ov23liSynthetic0000','Iv1.bad']) {
      const result=await device.request('/app','PUT',{...app,clientId})
      assert.equal(result.status,400); assert.equal(result.data.code,'INVALID_CLIENT_ID')
    }
    for (const appSlug of ['', 'https://github.com/apps/test','UPPERCASE','foo/bar','-unsafe','unsafe-']) {
      assert.equal((await device.request('/app','PUT',{...app,appSlug})).data.code,'INVALID_APP_SLUG')
    }
    assert.equal((await device.request('/app','PUT',{...app,client_secret:'synthetic-never-store'})).data.code,'INVALID_APP_CONFIG')
    assert.equal((await device.request('/app')).data.configured,false)
    assert.equal(remote.requests.length,0)
  })
  await t.test('settings persist locally through restart without environment or build metadata',async()=>{
    const configured=await device.request('/app','PUT',app)
    assert.equal(configured.status,200)
    assert.equal(configured.data.setup.installationUrl,'https://github.com/apps/cathub-synthetic/installations/new')
    await device.rpc('stop'); await once(device.child,'exit')
    device=await startDevice(root,'desktop',remote,false)
    assert.equal((await device.request('/app')).data.clientId,app.clientId)
    assert.equal((await device.rpc('page',{id:'byoa-local-note'})).title,'Offline preserved')
  })
  await t.test('GitHub client rejection and disabled Device Flow have comprehensible errors',async()=>{
    remote.deviceError='incorrect_client_credentials'
    const invalid=await device.request('/auth/start','POST')
    assert.equal(invalid.status,400); assert.equal(invalid.data.code,'INVALID_CLIENT_ID')
    remote.deviceError='device_flow_disabled'
    assert.equal((await device.request('/auth/start','POST')).data.code,'DEVICE_FLOW_DISABLED')
    remote.deviceError=''
    remote.offline=true
    assert.equal((await device.request('/auth/start','POST')).data.code,'OFFLINE')
    remote.offline=false
    remote.appOwnerId=999
    let started=await device.request('/auth/start','POST'); await device.rpc('tick',{ms:6000})
    assert.equal((await device.request(`/auth/status?sessionId=${started.data.sessionId}`)).data.code,'APP_OWNER_MISMATCH')
    assert.equal((await device.request('/status')).data.authenticated,false)
    remote.appOwnerId=null; remote.appClientId='Iv1.mismatchedclient'
    started=await device.request('/auth/start','POST'); await device.rpc('tick',{ms:6000})
    assert.equal((await device.request(`/auth/status?sessionId=${started.data.sessionId}`)).data.code,'APP_MISMATCH')
    remote.appClientId=app.clientId
    await login(device)
  })
  await t.test('connection tests validate installed App, privacy and permissions with GET requests only',async()=>{
    const begin=remote.requests.length
    const checked=await device.request('/test-connection','POST',{repository:remote.repository})
    assert.equal(checked.status,200); assert.equal(checked.data.ok,true); assert.equal(checked.data.preview.empty,true)
    assert.equal(checked.data.writeTestPerformed,false)
    assert.ok(remote.requests.slice(begin).every(r=>r.method==='GET'))
    remote.contentsPermission='read'
    assert.equal((await device.request('/test-connection','POST',{repository:remote.repository})).data.code,'REPOSITORY_SCOPE')
    remote.contentsPermission='write'; remote.appSlug='unrelated-app'
    assert.equal((await device.request('/repositories')).data.repositories.length,0)
    remote.appSlug=app.appSlug; remote.pushPermission=false
    assert.equal((await device.request('/test-connection','POST',{repository:remote.repository})).data.code,'REPOSITORY_PERMISSION')
    remote.pushPermission=true; remote.privateRepo=false
    assert.equal((await device.request('/connect','POST',{repository:remote.repository,mode:'initialize'})).status,403)
    remote.privateRepo=true
    assert.equal(remote.commits.size,0)
  })
  await t.test('nonempty repositories are detected without overwriting existing files',async()=>{
    const existing=remote.blob(Buffer.from('Existing readme must survive'))
    remote.commit(remote.tree(new Map([['README.md',existing]])),[])
    const head=remote.head
    const result=await device.request('/test-connection','POST',{repository:remote.repository})
    assert.equal(result.data.ok,false); assert.equal(result.data.preview.compatible,false)
    assert.equal((await device.request('/connect','POST',{repository:remote.repository,mode:'initialize'})).data.code,'INCOMPATIBLE_REPOSITORY')
    assert.equal(remote.head,head); assert.equal(remote.blobs.get(existing)!.toString(),'Existing readme must survive')
    remote.head=null
  })
  await t.test('same settings preserve credentials; invalid edits leave a working connection intact',async()=>{
    assert.equal((await device.request('/connect','POST',{repository:remote.repository,mode:'initialize'})).status,200)
    assert.equal((await sync(device)).state,'idle')
    assert.equal((await device.request('/app','PUT',app)).data.changed,false)
    assert.equal((await device.request('/app','PUT',{...app,clientId:'wrong'})).status,400)
    assert.equal((await device.request('/status')).data.connected,true)
    assert.equal((await device.request('/status')).data.authenticated,true)
  })
  await t.test('changing App cancels pending authorization, credentials and schedules without removing notes/history',async()=>{
    const before=await device.rpc('profile'), pending=await device.request('/auth/start','POST'), head=remote.head
    await device.request('/config','PUT',{autoSync:true})
    const updated=await device.request('/app','PUT',{clientId:'Iv23liSyntheticClient0000',appSlug:'replacement-app'})
    assert.equal(updated.status,200); assert.equal(updated.data.reauthorizationRequired,true)
    assert.equal((await device.request(`/auth/status?sessionId=${pending.data.sessionId}`)).data.state,'expired')
    const state=(await device.request('/status')).data
    assert.equal(state.authenticated,false); assert.equal(state.connected,false); assert.equal(state.config.autoSync,false)
    assert.equal(await device.rpc('timers'),0)
    assert.equal((await device.request('/repositories')).status,401)
    const after=await device.rpc('profile')
    assert.deepEqual(after.pages,before.pages); assert.deepEqual(after.history,before.history)
    assert.equal(remote.head,head)
    await device.request('/app','PUT',app)
    assert.equal((await device.request('/status')).data.authenticated,false,'Restoring old settings must not restore old credentials')
    await login(device)
  })
  await t.test('reset rotates authorization even for the same App; slug edits and removal invalidate credentials',async()=>{
    assert.equal((await device.request('/app/reset','POST')).data.reauthorizationRequired,true)
    assert.equal((await device.request('/app')).data.clientId,app.clientId)
    assert.equal((await device.request('/status')).data.authenticated,false)
    await login(device)
    await device.request('/app','PUT',{...app,appSlug:'another-slug'})
    assert.equal((await device.request('/status')).data.authenticated,false)
    await device.request('/app','PUT',app); await login(device)
    remote.expired=true
    const denied=await device.request('/repositories')
    assert.equal(denied.status,401); assert.equal(denied.data.code,'TOKEN_EXPIRED')
    assert.ok(!JSON.stringify(denied).includes('synthetic-access-token'))
    remote.expired=false
    assert.equal((await device.request('/app','DELETE')).status,200)
    assert.equal((await device.request('/app')).data.configured,false)
    remote.offline=true
    await device.rpc('seed',{id:'byoa-local-note',title:'Still offline'})
    assert.equal((await device.rpc('page',{id:'byoa-local-note'})).title,'Still offline')
    assert.equal((await device.request('/status')).data.authenticated,false)
    remote.offline=false
    assert.ok(!device.logs().includes('synthetic-access-token'))
    assert.ok(remote.requests.every(r=>!r.body?.includes('client_secret')))
  })
})

test('BYOA: two accounts and private Apps on one desktop isolate libraries, credentials and repository state', {timeout:60000}, async t => {
  const root = mkdtempSync(join(tmpdir(),'cathub-accounts-'))
  const alpha = new FakeGitHub(), beta = new FakeGitHub()
  beta.accountId=102; beta.login='beta'; beta.repository='beta/notes'; beta.repositoryId=202; beta.token='synthetic-beta-token'; beta.appSlug='beta-private-app'; beta.appClientId='Iv1.syntheticbetaclient'
  let authorizing = alpha
  const router = {handle: async (request: any) => {
    const host = new URL(request.url).hostname
    assert.ok(['github.com','api.github.com'].includes(host), 'No developer server receives data')
    const remote = host === 'github.com' ? authorizing : request.authorization === `Bearer ${beta.token}` ? beta : alpha
    if (request.url.includes('/repos/')) assert.ok(request.url.startsWith(`https://api.github.com/repos/${remote.repository}`), 'Token must match repository')
    return remote.handle(request)
  }} as FakeGitHub
  const desktop = await startDevice(root,'desktop',router)
  t.after(async () => { try { await desktop.rpc('stop'); await once(desktop.child,'exit') } finally { rmSync(root,{recursive:true,force:true}) } })
  await desktop.rpc('seed',{id:'alpha-note',title:'Alpha private'})
  await login(desktop)
  await desktop.rpc('revision',{id:'alpha-note'})
  assert.equal((await desktop.request('/connect','POST',{repository:alpha.repository,mode:'initialize'})).status,200)
  await desktop.request('/attachments/image-alpha/policy','PUT',{policy:'local-only'})
  assert.equal((await sync(desktop)).state,'idle')
  const before = await desktop.rpc('profile')
  assert.equal((await desktop.rpc('fullRequest',{path:'/pages',profile:before.uid})).profile,before.uid)
  assert.equal((await desktop.request('/preview','POST',{repository:'1mn3s/CatHub'})).data.code,'SOURCE_REPOSITORY_FORBIDDEN')
  assert.equal((await desktop.request('/preview','POST',{repository:beta.repository})).data.code,'REPOSITORY_SCOPE')
  const createdProfile=await desktop.request('/profiles','POST')
  assert.equal(createdProfile.status,200)
  assert.equal((await desktop.request('/app')).data.configured,false)
  await desktop.request('/app','PUT',{clientId:'Iv1.syntheticbetaclient',appSlug:beta.appSlug})
  authorizing = beta
  await login(desktop)
  const emptyBeta = await desktop.rpc('profile')
  assert.notEqual(emptyBeta.uid,before.uid)
  const staleWindow=await desktop.rpc('fullRequest',{path:'/pages',method:'POST',profile:before.uid,body:{title:'Must never enter beta'}})
  assert.equal(staleWindow.status,409)
  assert.equal(staleWindow.data.code,'PROFILE_CHANGED')
  const betaWindow=await desktop.rpc('fullRequest',{path:'/pages',profile:emptyBeta.uid})
  assert.equal(betaWindow.profile,emptyBeta.uid)
  assert.equal(betaWindow.data.pages.length,0)
  assert.equal(emptyBeta.history.length,0); assert.equal(emptyBeta.pages.length,0); assert.equal(emptyBeta.policies.length,0); assert.equal(emptyBeta.conflicts.length,0); assert.equal(emptyBeta.exports.length,0)
  assert.equal((await desktop.request('/status')).data.username,'beta')
  assert.equal((await desktop.request('/preview','POST',{repository:alpha.repository})).data.code,'REPOSITORY_SCOPE')
  beta.selection='all'
  assert.equal((await desktop.request('/repositories')).data.repositories.length,0)
  beta.selection='selected'
  await desktop.rpc('seed',{id:'beta-note',title:'Beta private'})
  await desktop.request('/connect','POST',{repository:beta.repository,mode:'initialize'})
  assert.equal((await sync(desktop)).state,'idle')
  const betaProfile = await desktop.rpc('profile')
  assert.notEqual(betaProfile.config.workspace_id,before.config.workspace_id)
  assert.notEqual(betaProfile.config.device_id,before.config.device_id)
  assert.deepEqual(Object.keys(alpha.manifest().notes),['alpha-note'])
  assert.deepEqual(Object.keys(beta.manifest().notes),['beta-note'])
  beta.repositoryId=999
  const head=beta.head
  assert.equal((await sync(desktop)).state,'error'); assert.equal(beta.head,head)
  beta.repositoryId=202
  // Reauthorize A without disconnecting B: its library and state must return.
  const selected=await desktop.request('/profiles/select','POST',{profileId:before.uid})
  assert.equal(selected.status,200)
  assert.equal((await desktop.request('/app')).data.appSlug,'cathub-synthetic')
  authorizing=alpha
  await login(desktop)
  const restored = await desktop.rpc('profile')
  assert.equal(restored.uid,before.uid)
  assert.deepEqual(restored.history,before.history)
  assert.deepEqual(restored.pages,before.pages)
  assert.deepEqual(restored.policies,before.policies)
  assert.deepEqual(restored.config,before.config)
  assert.deepEqual(restored.exports,before.exports)
  assert.equal((await desktop.request('/status')).data.username,'test')
  assert.equal(await desktop.rpc('page',{id:'beta-note'}),null)
  assert.equal((await sync(desktop)).state,'idle')
  assert.ok(alpha.requests.every(r=>!r.body?.includes('client_secret')))
  assert.ok(beta.requests.every(r=>!r.body?.includes('client_secret')))
})

test('GitHub Sync: isolated devices, Git Data, privacy, failure recovery and API contract', {timeout:180000}, async t => {
  const root = mkdtempSync(join(tmpdir(),'cathub-github-test-')), remote = new FakeGitHub()
  let a = await startDevice(root,'a',remote)
  let b = await startDevice(root,'b',remote)
  t.after(async () => { await Promise.all([a,b].map(async d => { try { await d.rpc('stop'); await once(d.child,'exit') } catch { d.child.kill() } })); rmSync(root,{recursive:true,force:true}) })
  const note = 'note-0001'
  await t.test('legacy transfers are off by default and require an explicit feature flag', async () => {
    assert.equal((await a.rpc('legacyRequest',{path:'/handshake',body:{password:'wrong'}})).data.code,'LEGACY_SYNC_DISABLED')
    await a.rpc('legacyFlag',{enabled:true})
    assert.equal((await a.rpc('legacyRequest',{path:'/handshake',body:{password:'wrong'}})).status,401)
    await a.rpc('legacyFlag',{enabled:false})
  })
  await t.test('missing GitHub App configuration is reported without pretending authentication succeeded', async () => {
    await a.rpc('appConfig',{clientId:''})
    assert.equal((await a.request('/status')).data.available,false)
    const start=await a.request('/auth/start','POST'); assert.equal(start.status,503); assert.equal(start.data.code,'APP_NOT_CONFIGURED')
    await a.rpc('appConfig',{clientId:'Iv1.syntheticclient'})
  })
  await t.test('Device Flow respects polling interval, slow_down, cancellation and no credential exposure', async () => {
    const start = await a.request('/auth/start','POST'), id = start.data.sessionId
    let before = remote.requests.filter(r=>r.url.includes('access_token')).length
    assert.equal((await a.request(`/auth/status?sessionId=${id}`)).data.state,'pending')
    assert.equal(remote.requests.filter(r=>r.url.includes('access_token')).length,before)
    remote.poll = 'slow_down'; await a.rpc('tick',{ms:6000}); await a.request(`/auth/status?sessionId=${id}`)
    before = remote.requests.filter(r=>r.url.includes('access_token')).length
    await a.rpc('tick',{ms:6000}); await a.request(`/auth/status?sessionId=${id}`)
    assert.equal(remote.requests.filter(r=>r.url.includes('access_token')).length,before)
    await a.request('/auth/cancel','POST',{sessionId:id}); assert.equal((await a.request(`/auth/status?sessionId=${id}`)).data.state,'expired')
    for(const [error,state] of [['access_denied','denied'],['expired_token','expired'],['incorrect_client_credentials','error']]) {
      remote.poll=error
      const session=await a.request('/auth/start','POST');await a.rpc('tick',{ms:6000})
      assert.equal((await a.request(`/auth/status?sessionId=${session.data.sessionId}`)).data.state,state)
    }
    remote.poll = 'authorized'; await login(a); await login(b)
    assert.equal((await a.request('/status')).data.authenticated,true)
  })
  await t.test('empty repository is initialized without Git and only allowlisted data is sent', async () => {
    await a.rpc('seed',{id:note,text:'Original',meta:{kind:'document',icon:'file'}})
    const legacy = await a.rpc('legacy'); assert.equal(legacy.target_dir,'synthetic-legacy-directory')
    assert.equal((await a.request('/connect','POST',{repository:'test/vault',branch:'main',mode:'initialize'})).status,200)
    await a.rpc('legacyFlag',{enabled:true})
    assert.equal((await a.rpc('legacyRequest',{path:'/now'})).data.code,'LEGACY_SYNC_DISABLED')
    await a.rpc('legacyFlag',{enabled:false})
    const status = await sync(a); assert.equal(status.state,'idle',JSON.stringify(status))
    assert.equal(Object.keys(remote.manifest().notes).length,1)
    assert.deepEqual([...remote.files().keys()].sort(),['cathub/manifest.json',`cathub/notes/${note}.json`])
    assert.ok(remote.requests.some(r=>r.method==='PUT' && r.url.includes('/contents/')))
  })
  await t.test('second device imports native notes and metadata', async () => {
    assert.equal((await b.request('/connect','POST',{repository:'test/vault',branch:'main',mode:'import'})).status,200)
    const status = await sync(b); assert.equal(status.state,'idle',JSON.stringify(status))
    assert.equal((await b.rpc('page',{id:note})).title,'Synthetic note')
    assert.equal((await b.rpc('metadata'))[note].icon,'file')
  })
  await t.test('refresh tokens renew expiring device-flow credentials without a client secret', async () => {
    remote.tokenLifetime=120; await login(b); await b.rpc('tick',{ms:121000}); remote.tokenLifetime=3600
    const before=remote.refreshes, result=await b.request('/repositories')
    assert.equal(result.status,200); assert.equal(remote.refreshes,before+1); assert.equal(result.data.canCreate,false)
    assert.ok(remote.requests.filter(r=>r.url.includes('access_token')).every(r=>!r.body?.includes('client_secret')))
  })
  await t.test('restart retains the confirmed baseline and produces no duplicate commit', async () => {
    const head=remote.head
    await b.rpc('stop'); await once(b.child,'exit')
    b=await startDevice(root,'b',remote); assert.equal((await b.request('/status')).data.connected,true)
    await login(b); assert.equal((await sync(b)).state,'idle'); assert.equal(remote.head,head)
  })
  await t.test('unchanged sync creates no commits and downloads no note bodies', async () => {
    const head = remote.head, before = remote.requests.length
    const files=()=>{const entries:[string,number][]=[];const walk=(p:string)=>{for(const f of readdirSync(p,{withFileTypes:true})){const path=join(p,f.name);f.isDirectory()?walk(path):entries.push([path,statSync(path).mtimeMs])}};walk(join(a.dir,'private'));return entries.sort(([x],[y])=>x.localeCompare(y))}
    const initialFiles=files()
    assert.equal((await sync(a)).state,'idle'); assert.equal(remote.head,head)
    assert.deepEqual(files(),initialFiles,'An idle sync must not rewrite private note exports or journals')
    assert.equal(remote.requests.slice(before).filter(r=>/\/git\/blobs\//.test(r.url)).length,1)
  })
  await t.test('local edit uploads and remote edit downloads incrementally', async () => {
    await a.rpc('seed',{id:note,text:'Local edit',title:'Local title'}); assert.equal((await sync(a)).state,'idle')
    assert.equal((await sync(b)).state,'idle'); assert.equal((await b.rpc('page',{id:note})).title,'Local title')
    remote.edit(note,'Remote edit'); assert.equal((await sync(a)).state,'idle'); assert.equal((await a.rpc('page',{id:note})).title,'Remote edit')
  })
  await t.test('restart replays a confirmed metadata journal after interrupted local application', async () => {
    remote.edit(note,'Recover metadata',false,{kind:'document',icon:'book'})
    await a.rpc('failMetadataOnce'); assert.equal((await sync(a)).state,'error'); const head=remote.head
    assert.equal((await a.rpc('page',{id:note})).title,'Recover metadata')
    await a.rpc('stop'); await once(a.child,'exit'); a=await startDevice(root,'a',remote)
    await login(a); assert.equal((await sync(a)).state,'idle'); assert.equal((await a.rpc('metadata'))[note].icon,'book'); assert.equal(remote.head,head)
  })
  await t.test('simultaneous edits preserve both versions until explicit both resolution', async () => {
    await sync(b); await a.rpc('seed',{id:note,text:'A simultaneous',title:'A simultaneous'}); await b.rpc('seed',{id:note,text:'B simultaneous',title:'B simultaneous'})
    await sync(a); assert.equal((await sync(b)).state,'conflict')
    assert.equal((await b.rpc('page',{id:note})).title,'B simultaneous')
    const conflicts = await b.request('/conflicts'); assert.equal(conflicts.data.conflicts.length,1)
    remote.loseRefConfirmation=true
    assert.equal((await b.request(`/conflicts/${conflicts.data.conflicts[0].id}/resolve`,'POST',{resolution:'both'})).status,200)
    assert.equal((await b.rpc('wait')).state,'offline')
    const publishedHead=remote.head, state=await sync(b)
    assert.equal(state.state,'idle',JSON.stringify(state)); assert.equal(Object.keys(remote.manifest().notes).length,2); assert.equal(remote.head,publishedHead,'A lost confirmation must not duplicate the conflict copy or create an empty commit')
  })
  await t.test('deletion versus edit conflicts preserve local data and support local resolution', async () => {
    await sync(a); await a.rpc('seed',{id:note,text:'Keep edit',title:'Keep edit'}); remote.edit(note,'',true)
    assert.equal((await sync(a)).state,'conflict'); assert.equal((await a.rpc('page',{id:note})).title,'Keep edit')
    const c = (await a.request('/conflicts')).data.conflicts[0]
    await a.request(`/conflicts/${c.id}/resolve`,'POST',{resolution:'local'}); assert.equal((await a.rpc('wait')).state,'idle'); assert.equal(remote.manifest().notes[note].deleted,false)
  })
  await t.test('remote conflict resolution and explicit tombstones apply safely in both directions', async () => {
    await sync(b); await b.rpc('seed',{id:note,title:'Conflicting local',text:'Conflicting local'}); remote.edit(note,'Chosen remote')
    assert.equal((await sync(b)).state,'conflict'); const conflict=(await b.request('/conflicts')).data.conflicts[0]
    await b.request(`/conflicts/${conflict.id}/resolve`,'POST',{resolution:'remote'}); assert.equal((await b.rpc('wait')).state,'idle'); assert.equal((await b.rpc('page',{id:note})).title,'Chosen remote')
    await b.rpc('seed',{id:'deletable-note',text:'Delete synthetic note'}); await sync(b); await sync(a)
    await b.rpc('delete',{id:'deletable-note'}); await sync(b); await sync(a); assert.equal(await a.rpc('page',{id:'deletable-note'}),null)
  })
  await t.test('remote descendants of excluded folders stay excluded and native JSON views round-trip intact', async () => {
    const native=JSON.stringify({kanban:{columns:[{id:'column-1',title:'Synthetic',cards:[]}]},canvas:{nodes:[],edges:[]},mermaid:'graph TD; A-->B'})
    await a.rpc('seed',{id:'excluded-folder',meta:{kind:'folder',icon:'folder'}})
    await a.rpc('seed',{id:'excluded-child',parentId:'excluded-folder',text:native})
    await sync(a); await b.request('/config','PUT',{excludedFolderIds:['excluded-folder']})
    assert.equal((await sync(b)).state,'idle'); assert.equal(await b.rpc('page',{id:'excluded-folder'}),null); assert.equal(await b.rpc('page',{id:'excluded-child'}),null)
    await b.request('/config','PUT',{excludedFolderIds:[]}); assert.equal((await sync(b)).state,'idle')
    const child=await b.rpc('page',{id:'excluded-child'}); assert.equal(child.parent_id,'excluded-folder'); assert.ok(child.content_json.includes('kanban'))
    assert.deepEqual(JSON.parse(JSON.parse(child.content_json).content[0].content[0].text),JSON.parse(native))
  })
  const image = randomUUID(), video = randomUUID(), big = randomUUID()
  await t.test('eligible referenced image is uploaded and transferred to the other device', async () => {
    await a.rpc('upload',{id:image,name:'synthetic.png',mime:'image/png',base64:png.toString('base64')})
    await a.rpc('seed',{id:'image-note',content:{type:'doc',content:[{type:'image',attrs:{src:`/api/uploads/${image}`}}]}})
    assert.equal((await sync(a)).state,'idle'); assert.equal(Object.keys(remote.manifest().attachments).length,1)
    assert.equal((await sync(b)).state,'idle')
  })
  await t.test('global and per-attachment policies exclude images without deleting local originals', async () => {
    await a.request('/config','PUT',{syncImages:false}); assert.equal((await sync(a)).state,'idle'); assert.equal(Object.keys(remote.manifest().attachments).length,0)
    assert.ok((await a.rpc('page',{id:'image-note'})).content_json.includes(image))
    await a.request(`/attachments/${image}/policy`,'PUT',{policy:'include'}); assert.equal((await sync(a)).state,'idle'); assert.equal(Object.keys(remote.manifest().attachments).length,1)
    await a.request(`/attachments/${image}/policy`,'PUT',{policy:'local-only'}); await sync(a); assert.equal(Object.keys(remote.manifest().attachments).length,0)
    await a.request('/config','PUT',{syncImages:true})
  })
  await t.test('large video and image above limit are ignored without reading their complete contents', async () => {
    const memory=await a.rpc('memory')
    await a.rpc('upload',{id:video,name:'synthetic.mp4',mime:'video/mp4',sparseSize:1024*1024*1024})
    await a.rpc('upload',{id:big,name:'too-large.png',mime:'image/png',sparseSize:11*1024*1024})
    await a.rpc('seed',{id:'video-note',content:{type:'doc',content:[{type:'video',attrs:{src:`/api/workspace/assets/${video}`,mimeType:'video/mp4'}},{type:'image',attrs:{src:`/api/uploads/${video}`}},{type:'image',attrs:{src:`/api/uploads/${big}`}}]}})
    await a.request(`/attachments/${video}/policy`,'PUT',{policy:'include'})
    const before = remote.blobs.size; assert.equal((await sync(a)).state,'idle'); assert.equal(Object.keys(remote.manifest().attachments).length,0)
    assert.ok([...remote.blobs.values()].every(b=>b.length < 1024*1024)); assert.ok(remote.blobs.size >= before)
    const after=await a.rpc('memory'); assert.ok(after.rss-memory.rss<128*1024*1024,'A 1 GiB video must not be buffered')
    t.diagnostic(`Sparse 1 GiB video scenario: RSS delta ${after.rss-memory.rss} bytes; process heapUsed ${after.heapUsed} bytes (single test run, not a general benchmark).`)
  })
  await t.test('embedded images become deduplicated portable assets and excluded JSON video bytes never leave the device', async () => {
    const imageUri=`data:image/png;base64,${png.toString('base64')}`, binary=Buffer.concat([Buffer.from([0,0,0,24]),Buffer.from('ftypisom'),Buffer.alloc(400)]).toString('base64')
    await a.rpc('seed',{id:'inline-image',text:JSON.stringify({image:imageUri})})
    await a.rpc('seed',{id:'inline-image-copy',text:JSON.stringify({image:imageUri})})
    await a.rpc('seed',{id:'inline-video',text:JSON.stringify({type:'video',base64:binary,thumbnail:imageUri})})
    const result=await sync(a); assert.equal(result.state,'idle',JSON.stringify(result))
    const refs=remote.manifest().notes['inline-image'].attachments; assert.equal(refs.length,1)
    assert.equal(Object.keys(remote.manifest().attachments).length,1)
    assert.equal(await a.rpc('uploadExists',{id:refs[0].id}),true)
    assert.ok((await a.rpc('page',{id:'inline-image'})).content_json.includes(imageUri))
    assert.ok([...remote.blobs.values()].every(bytes=>!bytes.includes(Buffer.from(binary))))
    assert.equal((await sync(b)).state,'idle'); assert.equal(await b.rpc('uploadExists',{id:refs[0].id}),true)
  })
  await t.test('public repository is rejected again before sending local changes', async () => {
    remote.privateRepo=false; const before=remote.commits.size
    const s=await sync(a); assert.equal(s.state,'error'); assert.equal(remote.commits.size,before)
    assert.equal((await a.request('/preview','POST',{repository:'test/vault',branch:'main'})).data.code,'REPOSITORY_SCOPE')
    remote.privateRepo=true
  })
  await t.test('invalid manifest or unexpected repository file is rejected without local writes', async () => {
    const head=remote.head, files=new Map(remote.files()); files.set('secrets.env',remote.blob(Buffer.from('never import'))); remote.commit(remote.tree(files),[head!])
    const before=await a.rpc('page',{id:note}); assert.equal((await sync(a)).state,'error'); assert.deepEqual(await a.rpc('page',{id:note}),before); remote.head=head
  })
  await t.test('incompatible workspace is refused and preview reports incompatible repository contents', async () => {
    const head=remote.head, files=new Map(remote.files()), m=remote.manifest(); m.workspaceId=randomUUID(); files.set('cathub/manifest.json',remote.blob(Buffer.from(JSON.stringify(m)))); remote.commit(remote.tree(files),[head!])
    assert.equal((await sync(a)).state,'error'); assert.equal((await a.request('/preview','POST',{repository:'test/vault',branch:'main'})).data.compatible,false); remote.head=head
    const badFiles=new Map(remote.files()); badFiles.set('unexpected.txt',remote.blob(Buffer.from('synthetic'))); remote.commit(remote.tree(badFiles),[head!])
    assert.equal((await a.request('/preview','POST',{repository:'test/vault',branch:'main'})).data.compatible,false); remote.head=head
  })
  await t.test('concurrent branch changes are reread without force pushing', async () => {
    await a.rpc('seed',{id:note,title:'Race-safe edit',text:'Race-safe edit'}); remote.race=true
    const result=await sync(a); assert.equal(result.state,'idle',JSON.stringify(result)); assert.equal(remote.race,false)
  })
  await t.test('expired token errors are safe and never include credentials', async () => {
    remote.expired=true; const result=await sync(a); assert.equal(result.state,'error'); assert.ok(!JSON.stringify(result).includes('synthetic-access-token')); remote.expired=false
  })
  await t.test('network/server unavailability keeps local notes intact', async () => {
    remote.offline=true; const before=await a.rpc('page',{id:note}); assert.equal((await sync(a)).state,'offline'); assert.deepEqual(await a.rpc('page',{id:note}),before); remote.offline=false
  })
  await t.test('interruption is cancellable and a later sync recovers', async () => {
    remote.delay=true; await a.request('/now','POST'); await a.request('/cancel','POST'); remote.delay=false
    assert.equal((await sync(a)).state,'idle')
  })
  await t.test('legacy configuration survives and automatic transfers stay off by default', async () => {
    const legacy=await a.rpc('legacy'); assert.equal(legacy.target_dir,'synthetic-legacy-directory'); assert.equal(legacy.activeIntervals,0); assert.equal(await a.rpc('timers'),0)
    await a.request('/config','PUT',{autoSync:true}); assert.equal(await a.rpc('timers'),1)
    await a.request('/config','PUT',{autoSync:true}); assert.equal(await a.rpc('timers'),1)
    await a.request('/config','PUT',{autoSync:false}); assert.equal(await a.rpc('timers'),0)
  })
  await t.test('interrupted uploads resume already-created blobs after rate limiting', async () => {
    for(let i=0;i<5;i++) await a.rpc('seed',{id:`resume-note-${i}`,text:`Resume synthetic ${i}`})
    const head=remote.head, before=remote.blobWrites
    remote.rateLimitAfterBlobs=before+2
    assert.equal((await sync(a)).state,'error'); assert.equal(remote.head,head); assert.equal(remote.blobWrites,before+2)
    remote.rateLimit=false;remote.rateLimitAfterBlobs=null;await a.rpc('tick',{ms:61000})
    const posted=remote.blobWrites,result=await sync(a);assert.equal(result.state,'idle',JSON.stringify(result));assert.equal(remote.blobWrites-posted,4)
    for(let i=0;i<5;i++) assert.ok(remote.manifest().notes[`resume-note-${i}`])
  })
  await t.test('GitHub rate limit creates a retry boundary and prevents aggressive retries', async () => {
    remote.rateLimit=true; assert.equal((await sync(a)).state,'error'); const before=remote.requests.length
    const result=await a.request('/now','POST'); assert.equal(result.status,429); assert.equal(result.data.code,'RATE_LIMIT'); assert.equal(remote.requests.length,before); remote.rateLimit=false
  })
  await t.test('disconnect retains notes, removes account credentials and disables timers', async () => {
    const before=await b.rpc('page',{id:note})
    await b.rpc('tick',{ms:3601000});remote.delay=true
    const refreshing=b.request('/repositories')
    assert.equal((await b.request('/disconnect','POST',{removeCredentials:true})).status,200)
    assert.ok((await refreshing).status>=400,'Disconnect must abort an in-flight token renewal')
    remote.delay=false
    assert.deepEqual(await b.rpc('page',{id:note}),before); const status=(await b.request('/status')).data
    assert.equal(status.connected,false); assert.equal(status.authenticated,false); assert.equal(await b.rpc('timers'),0)
  })
  await t.test('vault locking aborts tasks and clears scheduler and session credentials', async () => {
    await a.request('/config','PUT',{autoSync:true}); await a.rpc('lock'); assert.equal(await a.rpc('timers'),0)
    const status=await a.request('/status'); assert.equal(status.status,423); assert.equal(status.data.code,'LOCKED',JSON.stringify(status))
    await a.rpc('unlock'); assert.equal((await a.request('/status')).data.authenticated,false)
    const encryptedFiles:string[]=[]
    const visit=(p:string)=>{for(const f of readdirSync(p,{withFileTypes:true})){const path=join(p,f.name);f.isDirectory()?visit(path):encryptedFiles.push(path)}}
    visit(join(a.dir,'private'))
    assert.ok(encryptedFiles.length>0)
    for (const file of encryptedFiles) {
      if (file.endsWith('credentials-disabled')) assert.equal(readFileSync(file,'utf8'),'1')
      else assert.equal(readFileSync(file).subarray(0,8).toString(),'CATHUBV1')
    }
  })
  await t.test('tokens are absent from persistent files and logs', () => {
    const visit=(path:string) => { for (const item of readdirSync(path,{withFileTypes:true})) {
      const p=join(path,item.name); if (item.isDirectory()) visit(p)
      else if (!item.name.endsWith('.png')) { const bytes=readFileSync(p); assert.ok(!bytes.includes(Buffer.from('synthetic-access-token'))); assert.ok(!bytes.includes(Buffer.from('synthetic-refresh-token'))) }
    } }
    visit(join(a.dir,'private')); visit(join(b.dir,'private'))
    assert.ok(!a.logs().includes('synthetic-access-token')); assert.ok(!b.logs().includes('synthetic-access-token'))
  })
})

test('large-note processing, readonly diagnostics and safe partial sync with 34 notes / 11 folders', {timeout:120000}, async t => {
  const root=mkdtempSync(join(tmpdir(),'cathub-partial-')), remote=new FakeGitHub()
  let a=await startDevice(root,'a',remote)
  const b=await startDevice(root,'b',remote)
  t.after(async()=>{
    for (const d of [a,b]) {await d.rpc('stop');await once(d.child,'exit')}
    rmSync(root,{recursive:true,force:true})
  })
  const emptyFiles=readdirSync(a.dir,{recursive:true})
  assert.equal((await a.request('/diagnostics')).data.totalNotes,0)
  assert.deepEqual(readdirSync(a.dir,{recursive:true}),emptyFiles)
  await login(a); await login(b)
  for (let i=0;i<11;i++) await a.rpc('seed',{id:`folder-${i}`,meta:{kind:'folder',icon:'folder'}})
  for (let i=0;i<22;i++) await a.rpc('seed',{id:`small-${i}`,parentId:`folder-${i%11}`})
  await a.rpc('seedSynthetic',{id:'large-text',size:8*1024*1024+100})
  assert.equal((await a.request('/connect','POST',{repository:remote.repository,mode:'initialize'})).status,200)

  await t.test('first sync publishes 33 and retains the rejected original without a tombstone or baseline',async()=>{
    const result=await sync(a)
    assert.equal(result.state,'partial');assert.equal(result.partial,true)
    assert.equal(result.syncedNotes,33);assert.equal(result.pendingNotes,1)
    assert.equal(result.noteIssues[0].code,'NOTE_TOO_LARGE')
    assert.equal(Object.keys(remote.manifest().notes).length,33)
    assert.equal(remote.manifest().notes['large-text'],undefined)
    const profile=await a.rpc('profile')
    assert.equal(JSON.parse(profile.config.baseline_json)['large-text'],undefined)
    assert.equal(profile.pages.length,34)
  })
  await t.test('diagnostics are readonly and report size/path without bodies',async()=>{
    const before=await a.rpc('profile'), files=readdirSync(join(a.dir,'private'),{recursive:true})
    const result=await a.request('/diagnostics')
    assert.equal(result.status,200);assert.equal(result.data.readOnly,true)
    const large=result.data.notes.find((n:any)=>n.id==='large-text')
    assert.equal(large.state,'TOO_LARGE');assert.ok(large.rawBytes>8*1024*1024)
    assert.ok(large.estimatedWireBytes>8*1024*1024)
    assert.deepEqual(large.path,['Synthetic large note'])
    assert.ok(!JSON.stringify(result).includes('texto texto'))
    assert.deepEqual(await a.rpc('profile'),before)
    assert.deepEqual(readdirSync(join(a.dir,'private'),{recursive:true}),files)
    const offline=JSON.parse(execFileSync(process.execPath,['--import','tsx','server/scripts/github-sync-diagnose.mjs',join(a.dir,'data','study-hub.sqlite'),before.config.user_id],{cwd:resolve(import.meta.dirname,'../..'),encoding:'utf8',windowsHide:true}))
    assert.equal(offline.readOnly,true);assert.equal(offline.totalNotes,34)
    assert.deepEqual(await a.rpc('profile'),before)
  })
  await t.test('second device receives the compatible library',async()=>{
    assert.equal((await b.request('/connect','POST',{repository:remote.repository,mode:'import'})).status,200)
    assert.equal((await sync(b)).state,'idle')
    assert.equal((await b.rpc('profile')).pages.length,33)
  })
  await t.test('pending state survives restart without advancing its baseline',async()=>{
    await a.rpc('stop');await once(a.child,'exit')
    a=await startDevice(root,'a',remote)
    const status=(await a.request('/status')).data
    assert.equal(status.state,'partial');assert.equal(status.pendingNotes,1);assert.equal(status.syncedNotes,33)
    await login(a)
  })
  await t.test('images above 8 MiB are extracted once and original stays byte-for-byte intact',async()=>{
    await a.rpc('seedSynthetic',{id:'large-text',kind:'images',size:4*1024*1024,count:2})
    const original=(await a.rpc('page',{id:'large-text'})).content_json
    const diag=(await a.request('/diagnostics')).data.notes.find((n:any)=>n.id==='large-text')
    assert.equal(diag.embeddedImages,2);assert.equal(diag.duplicateImages,1)
    assert.ok(diag.estimatedWireBytes<2000)
    const memoryBefore=await a.rpc('memory')
    assert.equal((await sync(a)).state,'idle')
    const memoryAfter=await a.rpc('memory')
    t.diagnostic(`Synthetic >8 MiB image sync: RSS before=${memoryBefore.rss}, after=${memoryAfter.rss}, lifetime peak=${memoryAfter.maxRSS} KiB (includes seeding and diagnostics).`)
    assert.equal((await a.rpc('page',{id:'large-text'})).content_json,original)
    assert.equal(Object.keys(remote.manifest().attachments).length,1)
    const ref=Object.values(remote.manifest().attachments)[0]
    assert.equal(ref.size,4*1024*1024)
    assert.equal((await sync(b)).state,'idle')
    assert.equal(await b.rpc('uploadExists',{id:ref.id}),true)
  })
  await t.test('oversized existing note retains remote content, attachments and baseline even when policy changes',async()=>{
    const before=remote.manifest(), baseline=JSON.parse((await a.rpc('profile')).config.baseline_json)
    await a.rpc('seedSynthetic',{id:'large-text',size:9*1024*1024})
    await a.request('/config','PUT',{syncImages:false})
    await a.rpc('seed',{id:'small-0',text:'other note changes normally'})
    const result=await sync(a)
    assert.equal(result.state,'partial')
    assert.deepEqual(remote.manifest().notes['large-text'],before.notes['large-text'])
    assert.deepEqual(remote.manifest().attachments,before.attachments)
    assert.equal(JSON.parse((await a.rpc('profile')).config.baseline_json)['large-text'],baseline['large-text'])
    assert.ok(remote.manifest().notes['small-0'].hash!==before.notes['small-0'].hash)
    assert.equal((await sync(b)).state,'idle')
    assert.ok((await a.rpc('page',{id:'large-text'})).content_json.length>8*1024*1024)
  })
  await t.test('reprocessing recovers the note and malformed depth is isolated',async()=>{
    await a.rpc('seed',{id:'large-text',text:'recovered'})
    assert.equal((await a.request('/notes/large-text/reprocess','POST')).status,200)
    assert.equal((await a.rpc('wait')).state,'idle')
    await a.rpc('seedSynthetic',{id:'deep-note',kind:'deep'})
    await a.rpc('seed',{id:'deep-child',parentId:'deep-note'})
    const result=await sync(a)
    assert.equal(result.state,'partial');assert.equal(result.pendingNotes,2)
    assert.equal(result.noteIssues.find((n:any)=>n.id==='deep-note').code,'INVALID_CONTENT')
    assert.equal(result.noteIssues.find((n:any)=>n.id==='deep-child').code,'BLOCKED_PARENT')
    assert.equal(remote.manifest().notes['deep-note'],undefined)
    assert.equal(remote.manifest().notes['deep-child'],undefined)
  })
  await t.test('wire envelope, local read limit and protected note diagnostics',async()=>{
    await a.rpc('seedSynthetic',{id:'envelope-note',size:8*1024*1024-200})
    await a.rpc('seedSynthetic',{id:'local-limit',size:24*1024*1024+1})
    await a.rpc('seed',{id:'locked-note',content:{type:'doc',attrs:{folderLock:{alg:'scrypt-v1',salt:'0'.repeat(32),hash:'0'.repeat(128)}},content:[{type:'paragraph'}]}})
    const result=await sync(a)
    assert.equal(result.noteIssues.find((n:any)=>n.id==='envelope-note').code,'NOTE_TOO_LARGE')
    assert.equal(result.noteIssues.find((n:any)=>n.id==='local-limit').code,'LOCAL_NOTE_TOO_LARGE')
    const diag=(await a.request('/diagnostics')).data
    assert.equal(diag.notes.find((n:any)=>n.id==='locked-note').locked,true)
    const op=JSON.parse(remote.blobs.get(remote.files().get('cathub/notes/locked-note.json')!)!.toString())
    assert.equal(op.record.page.content.attrs?.folderLock,undefined)
  })
  await t.test('unsupported documents and interruption do not block compatible changes or modify originals',async()=>{
    await a.rpc('seed',{id:'unsupported-note',content:{type:'doc',content:[{type:'unsupported-plugin',attrs:{binary:[1,2,3]}}]}})
    const before=await a.rpc('page',{id:'unsupported-note'})
    assert.equal((await a.rpc('interruptScan')).checks,3)
    assert.deepEqual(await a.rpc('page',{id:'unsupported-note'}),before)
    const result=await sync(a)
    assert.equal(result.state,'partial')
    assert.equal(result.noteIssues.find((n:any)=>n.id==='unsupported-note').code,'INVALID_CONTENT')
    assert.equal(remote.manifest().notes['unsupported-note'],undefined)
    assert.deepEqual(await a.rpc('page',{id:'unsupported-note'}),before)
  })
  await t.test('a blocked descendant keeps its previous remote ancestor alive',async()=>{
    await a.rpc('seed',{id:'held-parent'})
    await a.rpc('seed',{id:'held-child',parentId:'held-parent'})
    await sync(a)
    const previous=remote.manifest()
    await a.rpc('seedSynthetic',{id:'held-child',parentId:'held-parent',size:9*1024*1024})
    await a.rpc('delete',{id:'held-parent'})
    const result=await sync(a)
    assert.equal(result.noteIssues.find((n:any)=>n.id==='held-parent').code,'BLOCKED_CHILD')
    assert.deepEqual(remote.manifest().notes['held-parent'],previous.notes['held-parent'])
    assert.deepEqual(remote.manifest().notes['held-child'],previous.notes['held-child'])
  })
})

test('JSON input budget handles escaped quotes and nested plugin JSON; content-ID policies remain effective', () => {
  const braces='['.repeat(150)
  assert.doesNotThrow(()=>checkLocalJson(JSON.stringify({text:`quoted \\" ${braces}`})))
  assert.throws(()=>checkLocalJson('['.repeat(101)+'0'+']'.repeat(101)),/profundidade/)
  const nested='['.repeat(101)+'0'+']'.repeat(101)
  assert.throws(()=>sanitize({plugin:nested},defaults,()=> 'inherit'),/profundidade/)
  const raw=`data:image/png;base64,${png.toString('base64')}`
  let id=''
  sanitize(raw,defaults,()=> 'inherit',false,0,(key)=>{id=key;return `/api/uploads/${key}`})
  assert.ok(id)
  assert.match(String(sanitize(raw,defaults,key=>key===id?'local-only':'inherit',false,0,()=>{throw Error('excluded image extracted')})),/^cathub-local:/)
  assert.equal(sanitize(raw,{...defaults,syncImages:false},key=>key===id?'include':'inherit',false,0,key=>`/api/uploads/${key}`),`/api/uploads/${id}`)
  assert.match(String(sanitize('data:image/png;base64,AAAA!!!!',defaults,()=> 'inherit')),/^cathub-local:/)
})

test('embedded binary exclusions, portable references, thumbnails and malicious manifests', async () => {
  const video=Buffer.concat([Buffer.from([0,0,0,24]),Buffer.from('ftypisom'),Buffer.alloc(400)]).toString('base64')
  const payload={ type:'video',src:`data:video/mp4;base64,${video}`,json:JSON.stringify({base64:video}),thumbnail:`data:image/png;base64,${png.toString('base64')}`,path:'C:\\Users\\synthetic\\private.mp4' }
  const clean=JSON.stringify(sanitize(payload,defaults,()=> 'inherit'))
  assert.ok(!clean.includes(video)); assert.ok(!clean.includes('data:image')); assert.ok(!clean.includes('C:'))
  const blocked=JSON.stringify(sanitize({image:`data:image/png;base64,${png.toString('base64')}`},{...defaults,syncImages:false},()=> 'inherit'))
  assert.ok(!blocked.includes('data:image'))
  assert.ok(JSON.stringify(sanitize(payload,defaults,()=> 'include')).includes('data:image/png'))
  assert.ok(!JSON.stringify(sanitize(payload,defaults,()=> 'include')).includes(video))
  assert.equal(allowedImage({name:'spoof.png',mime:'image/png',size:100},'include',defaults,Buffer.from(video,'base64')),false)
  const m:Manifest={format:'cathub-github-sync',schemaVersion:1,workspaceId:randomUUID(),notes:{},attachments:{}}
  assert.throws(()=>validateManifest({...m,schemaVersion:99}))
  assert.throws(()=>validateManifest({...m,notes:{'../../escape':{}}}))
  assert.throws(()=>validateManifest({...m,attachments:{'asset:test':{path:'../../escape'}}}))
  const id='validation-note', stamp='2026-01-01T00:00:00.000Z'
  const record={kind:'page' as const,page:{id,parentId:null,title:'Synthetic',content:{type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'Synthetic'}]}]},tags:[],pinned:false,createdAt:stamp,updatedAt:stamp},meta:null}
  const op={format:'cathub-folder-operation' as const,version:1 as const,workspaceId:m.workspaceId,id:randomUUID(),deviceId:randomUUID(),noteId:id,parents:[],at:stamp,record,hash:recordHash(record)}
  m.notes[id]={hash:op.hash,path:`cathub/notes/${id}.json`,revision:op.id,deleted:false,parentId:null,attachments:[]}
  assert.equal(validateRemoteOperation(op,m,id).hash,op.hash)
  assert.throws(()=>validateRemoteOperation({...op,record:{...record,page:{...record.page,title:'Tampered'}}},m,id))
  const unsafe=structuredClone(op);(unsafe.record.page.content as any).attrs={untrustedScript:'javascript:alert(1)'};unsafe.hash=recordHash(unsafe.record)
  const unsafeManifest=structuredClone(m);unsafeManifest.notes[id].hash=unsafe.hash
  assert.throws(()=>validateRemoteOperation(unsafe,unsafeManifest,id))
  const cyclic=structuredClone(m);cyclic.notes[id].parentId=id
  assert.throws(()=>validateManifest(cyclic))
  const bytes=JSON.stringify(sanitize(JSON.stringify({type:'Buffer',data:[0,0,0,24,102,116,121,112,...new Array(128).fill(0)]}),defaults,()=> 'include'))
  assert.ok(bytes.includes('cathub-local:'));assert.ok(!bytes.includes('102,116,121,112'))
})

test('HTTP network failures and oversized responses produce safe bounded errors', async () => {
  const offline=new GitHubClient(async()=> 'fake',async()=>{throw new Error('secret response')})
  await assert.rejects(()=>offline.request('/user'),(e:any)=>e.code==='OFFLINE' && !e.message.includes('secret'))
  const tooLarge=new GitHubClient(async()=> 'fake',async()=>new Response('x'.repeat(200)))
  await assert.rejects(()=>tooLarge.request('/user','GET',undefined,100),(e:any)=>e.code==='LIMIT_EXCEEDED')
})

test('GitHub Sync regression audit: timers, local drafts, conflict attachments, large-note lag and unexpected restart', {timeout:180000}, async t => {
  const root = mkdtempSync(join(tmpdir(), 'cathub-gh-regression-')), remote = new FakeGitHub()
  let a = await startDevice(root, 'a', remote)
  let b = await startDevice(root, 'b', remote)
  t.after(async () => {
    await Promise.all([a, b].map(async d => { try { await d.rpc('stop'); await once(d.child, 'exit') } catch { d.child.kill() } }))
    rmSync(root, { recursive: true, force: true })
  })
  await login(a); await login(b)

  const imgId = randomUUID()
  await a.rpc('upload', { id: imgId, name: 'diagram.png', mime: 'image/png', base64: png.toString('base64') })
  await a.rpc('seed', { id: 'draft-edit-note', title: 'Draft Edit v1', text: 'v1' })
  await a.rpc('seed', { id: 'draft-del-note', title: 'Draft Delete v1', text: 'v1' })
  await a.rpc('seed', { id: 'conflict-img-note', title: 'Conflict Image v1', content: { type: 'doc', content: [{ type: 'image', attrs: { src: `/api/uploads/${imgId}` } }] } })
  await a.rpc('seed', { id: 'other-note', title: 'Other v1', text: 'v1' })

  assert.equal((await a.request('/connect', 'POST', { repository: remote.repository, branch: 'main', mode: 'initialize' })).status, 200)
  assert.equal((await sync(a)).state, 'idle')
  assert.equal((await b.request('/connect', 'POST', { repository: remote.repository, branch: 'main', mode: 'import' })).status, 200)
  assert.equal((await sync(b)).state, 'idle')

  await t.test('starting a sync clears any pending backend schedule timer to prevent mid-sync overlap', async () => {
    await a.request('/config', 'PUT', { autoSync: true, intervalMinutes: 5 })
    assert.equal(await a.rpc('timers'), 1)
    const run = await a.rpc('startAndCheckTimers')
    assert.equal(run.timersDuringRun, 0)
    assert.equal(run.timersAfterRun, 1)
    assert.equal(run.status.state, 'idle')
    await a.request('/config', 'PUT', { autoSync: false })
    assert.equal(await a.rpc('timers'), 0)
  })

  await t.test('active local_page_drafts prevent remote overwrite and cascade deletion without advancing baseline or remote head', async () => {
    const beforeEdit = await a.rpc('page', { id: 'draft-edit-note' })
    await a.rpc('saveDraft', { id: 'draft-edit-note', patch: { title: 'Unsaved typing' } })
    await b.rpc('seed', { id: 'draft-edit-note', title: 'Device B edit', text: 'from B' })
    assert.equal((await sync(b)).state, 'idle')
    const headBefore = remote.head
    await a.rpc('seed', { id: 'other-note', title: 'Other local change', text: 'should wait' })
    const failedEdit = await sync(a)
    assert.equal(failedEdit.state, 'error')
    assert.equal(remote.head, headBefore, 'Pre-publish local draft guard must not push an orphan commit')
    assert.equal((await a.rpc('page', { id: 'draft-edit-note' })).version, beforeEdit.version)
    assert.equal(await a.rpc('hasDraft', { id: 'draft-edit-note' }), true)

    await a.rpc('clearDrafts')
    await a.rpc('saveDraft', { id: 'draft-del-note', patch: { title: 'Unsaved draft before remote delete' } })
    await b.rpc('delete', { id: 'draft-del-note' })
    assert.equal((await sync(b)).state, 'idle')
    const failedDel = await sync(a)
    assert.equal(failedDel.state, 'error')
    assert.ok(await a.rpc('page', { id: 'draft-del-note' }), 'Note with active draft must not be deleted')
    assert.equal(await a.rpc('hasDraft', { id: 'draft-del-note' }), true, 'Active draft must never be cascade-deleted')

    // Unexpected abrupt kill (SIGKILL) preserves local drafts, baseline and allows clean recovery
    a.child.kill('SIGKILL')
    await once(a.child, 'exit')
    a = await startDevice(root, 'a', remote)
    assert.equal(await a.rpc('hasDraft', { id: 'draft-del-note' }), true)
    await login(a)
    await a.rpc('clearDrafts')
    assert.equal((await sync(a)).state, 'idle')
    assert.equal(await a.rpc('page', { id: 'draft-del-note' }), null)
    assert.equal((await a.rpc('page', { id: 'draft-edit-note' })).title, 'Device B edit')
  })

  await t.test('unresolved conflict protects remote attachments even when syncImages is disabled locally', async () => {
    await sync(b)
    await b.rpc('seed', {
      id: 'conflict-img-note',
      title: 'Remote keeps image',
      content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'remote' }] }, { type: 'image', attrs: { src: `/api/uploads/${imgId}` } }] }
    })
    assert.equal((await sync(b)).state, 'idle')
    const remoteAttBefore = structuredClone(remote.manifest().attachments)
    const imgPath = Object.values(remoteAttBefore)[0].path
    assert.ok(remote.files().has(imgPath))

    await a.rpc('seed', { id: 'conflict-img-note', title: 'Local removed image', text: 'local without image' })
    await a.rpc('seed', { id: 'other-note', title: 'Other note upload alongside conflict', text: 'v3' })
    await a.request('/config', 'PUT', { syncImages: false })

    const conflictSync = await sync(a)
    assert.equal(conflictSync.state, 'conflict')
    assert.equal(conflictSync.conflicts, 1)
    assert.deepEqual(remote.manifest().attachments, remoteAttBefore)
    assert.ok(remote.files().has(imgPath), 'Remote image blob for unresolved conflict must remain in Git tree')

    // Offline while conflict exists preserves local state; resolving as remote after reconnect restores cleanly
    remote.offline = true
    assert.equal((await sync(a)).state, 'offline')
    remote.offline = false

    const conflicts = (await a.request('/conflicts')).data.conflicts
    assert.equal(conflicts.length, 1)
    await a.request('/config', 'PUT', { syncImages: true })
    assert.equal((await a.request(`/conflicts/${conflicts[0].id}/resolve`, 'POST', { resolution: 'remote' })).status, 200)
    assert.equal((await a.rpc('wait')).state, 'idle')
    assert.equal((await a.rpc('page', { id: 'conflict-img-note' })).title, 'Remote keeps image')
    assert.ok(remote.files().has(imgPath))
  })

  await t.test('large-note export yields across stages and preserves derived cache across restart', async () => {
    await a.rpc('seedSynthetic', { id: 'large-lag-1', size: 4 * 1024 * 1024 })
    await a.rpc('seedSynthetic', { id: 'large-lag-2', size: 1.5 * 1024 * 1024 })
    const measured = await a.rpc('syncWithLag')
    assert.equal(measured.status.state, 'idle', JSON.stringify(measured.status))
    t.diagnostic(`Large-note export event loop lag: elapsed=${Math.round(measured.elapsedMs)}ms, max=${Math.round(measured.maxLagMs)}ms, p95=${Math.round(measured.p95LagMs)}ms, mean=${Math.round(measured.meanLagMs)}ms`)
    assert.ok(measured.p95LagMs < 250, `Expected p95 event loop lag < 250ms, got ${measured.p95LagMs}ms`)

    // Restart device A and verify derived cache avoids re-uploading or changing remote head
    const head = remote.head
    await a.rpc('stop'); await once(a.child, 'exit')
    a = await startDevice(root, 'a', remote)
    await login(a)
    const afterRestart = await sync(a)
    assert.equal(afterRestart.state, 'idle')
    assert.equal(remote.head, head)
    assert.equal((await sync(b)).state, 'idle')
    assert.ok((await b.rpc('page', { id: 'large-lag-1' })).content_json.length > 4 * 1024 * 1024)
  })
})
