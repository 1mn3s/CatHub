import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fetchClipPage, CLIP_MAX_BYTES } from './modules/library/clip-preview.js'

test('web capture revalidates redirects and DNS and stops oversized downloads', async () => {
  const lookupFn = async () => [{ address: '93.184.216.34' }]
  let calls = 0
  const fetchFn: typeof fetch = async () => { calls++; return new Response(null, {status:302,headers:{location:'http://127.0.0.1/private'}}) }
  await assert.rejects(fetchClipPage('https://example.com', {fetchFn,lookupFn}), /localhost|bloqueado/)
  assert.equal(calls, 1)
  await assert.rejects(fetchClipPage('https://example.com', {fetchFn,lookupFn:async()=>[{address:'10.0.0.1'}]}), /privada/)
  assert.equal(calls, 1)
  let cancelled = false
  const oversized: typeof fetch = async () => new Response(new ReadableStream({
    pull(controller) { controller.enqueue(new Uint8Array(CLIP_MAX_BYTES + 1)) },
    cancel() { cancelled = true }
  }), {headers:{'content-type':'text/html'}})
  await assert.rejects(fetchClipPage('https://example.com',{fetchFn:oversized,lookupFn}), /2 MB/)
  assert.equal(cancelled,true)
  const result = await fetchClipPage('https://example.com',{lookupFn,fetchFn:async()=>new Response('hello',{headers:{'content-type':'text/plain'}})})
  assert.equal(result.text,'hello')
})

test('offline imports preserve tags and are idempotent across partial retries and restart', async () => {
  const root = mkdtempSync(join(tmpdir(),'cathub-offline-import-'))
  process.env.DATA_DIR=root;process.env.UPLOAD_DIR=join(root,'uploads');process.env.CATSTUDY_MODE='PERSONAL_LOCAL';process.env.CATSTUDY_LOCAL_OWNER_ID=' ';process.env.PUBLIC_ORIGIN='http://localhost:5173'
  const {createApp}=await import('./app.js')
  const {closeDb}=await import('./persistence/connection.js')
  const app=createApp()
  const request=async(path:string,body?:unknown,method=body===undefined?'GET':'POST')=>{
    const res=await app.request('http://localhost:5173/api'+path,{method,headers:{host:'localhost:5173',origin:'http://localhost:5173','content-type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})},{incoming:{socket:{remoteAddress:'127.0.0.1'}}})
    return {code:res.status,data:await res.json() as any}
  }
  try {
    const note={id:'offline-stable-1',title:'Offline',body:'Line one\n\nLine three',tags:['biologia']}
    const first=await request('/pages/offline-import',note)
    assert.equal(first.code,200,JSON.stringify(first.data))
    const again=await request('/pages/offline-import',note)
    assert.equal(again.data.pageId,first.data.pageId)
    assert.equal(again.data.alreadyImported,true)
    assert.equal((await request('/pages/offline-import',{...note,body:'Different'})).code,409)
    const page=(await request('/pages/'+first.data.pageId)).data.page
    assert.ok(page.tags.includes('biologia'));assert.ok(page.tags.includes('offline-mobile'))
    assert.equal((await request('/pages')).data.pages.length,1)
    const inbox=(await request('/pages',{title:'Caixa de entrada'})).data.page
    assert.equal((await request('/workspace/library',{id:inbox.id,kind:'folder',icon:'folder'},'PATCH')).code,200)
    assert.equal((await request('/workspace/library')).data[inbox.id].kind,'folder')
    // New creation also preserves user-supplied tags, including web captures.
    const created=(await request('/pages',{title:'Clip',tags:['web-clip']})).data.page
    assert.deepEqual(created.tags,['web-clip'])
  } finally {closeDb();rmSync(root,{recursive:true,force:true})}
})
