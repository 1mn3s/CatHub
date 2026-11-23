import {Client} from '@modelcontextprotocol/sdk/client/index.js'
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import {captureDOM} from '../extensions/cat-clipper/core.js'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const directory = mkdtempSync(join(tmpdir(), 'knowledge-browser-'))
const reserved = createServer().listen(0, '127.0.0.1')
await once(reserved, 'listening')
const port = reserved.address().port
await new Promise((r) => reserved.close(r))
const base = `http://127.0.0.1:${port}`
const server = spawn(process.execPath, ['server/dist/index.js'], {
  windowsHide: true,
  stdio: ['ignore', 'pipe', 'pipe'],
  env: {
    ...process.env,
    DATA_DIR: directory,
    HOST: '127.0.0.1',
    PORT: String(port),
    PUBLIC_ORIGIN: base,
    CATSTUDY_MODE: 'PERSONAL_LOCAL',
    CATSTUDY_LOCAL_OWNER_ID: '',
    CATSTUDY_AI_TIMEOUT_MS: '120000'
  }
})
let browser,
  logs = ''
server.stdout.on('data', (v) => {
  logs += v
})
server.stderr.on('data', (v) => {
  logs += v
})
async function api(path, method = 'GET', body) {
  const response = await fetch(base + '/api' + path, {
    method,
    headers: { origin: base, 'content-type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {})
  })
  assert.ok(response.ok, `${path}: ${response.status}`)
  return response.json()
}
try {
 for(let i=0;i<100;i++){try{if((await fetch(base+'/api/health')).ok)break}catch{}await new Promise(r=>setTimeout(r,100))}
 browser=await chromium.launch({headless:true})
 const page=await browser.newPage({viewport:{width:1280,height:900}})
 await page.goto(base)
 await page.getByTitle('Conhecimento',{exact:true}).click()
 await page.getByRole('heading',{name:'Conhecimento',exact:true}).waitFor()
 await page.getByLabel('T\u00edtulo',{exact:true}).fill('Browser document')
 await page.getByLabel('Texto',{exact:true}).fill('A local knowledge capture')
 await page.getByRole('button',{name:'Salvar captura',exact:true}).click()
 await page.getByRole('button',{name:'Browser document',exact:true}).waitFor()
 await page.getByLabel('Palavras ou "frase exata"',{exact:true}).fill('"local knowledge"')
 await page.getByRole('button',{name:'Pesquisar',exact:true}).click()
 await page.getByText('1 resultados',{exact:true}).waitFor()
 await page.evaluate(()=>document.fonts.ready)
 assert.ok(await page.evaluate(()=>document.fonts.check('400 16px Inter')))
 const families=await page.locator('dialog h2,dialog button,dialog input,dialog textarea').evaluateAll(nodes=>nodes.map(n=>getComputedStyle(n).fontFamily))
 assert.ok(families.every(f=>f.includes('Inter')),families.join(','))
 await page.setViewportSize({width:390,height:844})
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
 assert.equal((await fetch(base+'/mcp',{method:'POST',headers:{'content-type':'application/json'},body:'{}'})).status,404)
 const {pages}=await api('/pages')
 await api('/knowledge/mcp','POST',{confirm:true,enabled:true})
 const mcpGrant=await api('/knowledge/mcp/credentials','POST',{confirm:true,resources:['note:'+pages[0].id]})
 const client=new Client({name:'cat-test-client',version:'1.0.0'})
 const transport=new StreamableHTTPClientTransport(new URL(base+'/mcp'),{requestInit:{headers:{Authorization:'Bearer '+mcpGrant.token}}})
 await client.connect(transport)
 const tools=await client.listTools();assert.equal(tools.tools.length,7)
 const notes=await client.callTool({name:'list_notes',arguments:{}})
 assert.equal(JSON.parse(notes.content[0].text).total,1)
 const outside=await client.callTool({name:'get_note',arguments:{id:pages[1].id}});assert.equal(outside.isError,true)
 await api('/knowledge/credentials/'+mcpGrant.id,'DELETE')
 await assert.rejects(()=>client.callTool({name:'list_notes',arguments:{}}))
 await client.close()
 await api('/knowledge/mcp','POST',{confirm:true,enabled:false})
 const origin='chrome-extension://'+'a'.repeat(32)
 const credential=await api('/knowledge/credentials','POST',{confirm:true,scopes:['capture:write'],origin})
 await page.setContent('<article><h1>Article fixture</h1><p>Safe article</p><script type="application/json">evil content</script></article>')
 const captured=await page.evaluate(captureDOM,'article')
 assert.ok(captured.content.includes('Safe article'));assert.ok(!captured.content.includes('evil content'))
 const headers={origin,authorization:'Bearer '+credential.token,'content-type':'application/json'}
 const capturedBody={kind:'article',title:'Clipper fixture',url:'https://example.com/fixture',content:captured.content}
 const saved=await fetch(base+'/capture-api',{method:'POST',headers,body:JSON.stringify(capturedBody)})
 assert.equal(saved.status,200)
 const duplicate=await fetch(base+'/capture-api',{method:'POST',headers,body:JSON.stringify(capturedBody)})
 assert.equal((await duplicate.json()).duplicate,true)
 const denied=await fetch(base+'/capture-api',{method:'POST',headers:{...headers,authorization:'Bearer invalid'},body:JSON.stringify(capturedBody)})
 assert.equal(denied.status,401)
 await api('/knowledge/credentials/'+credential.id,'DELETE')
 assert.equal((await fetch(base+'/capture-api',{method:'POST',headers,body:JSON.stringify(capturedBody)})).status,403)
 console.log('Knowledge Intelligence browser: lazy documents, capture, local Inter fonts and mobile passed')
}finally{await browser?.close();server.kill();if(server.exitCode===null)await once(server,'exit').catch(()=>{});rmSync(directory,{recursive:true,force:true})}
