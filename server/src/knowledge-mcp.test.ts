import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve,sep} from 'node:path'
test('MCP: OFF, explicit scopes, owner/resource restrictions, revocation, no writes and isolated official transports',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'cat-mcp-'));process.env.DATA_DIR=dir
 const {db}=await import('./persistence/connection.js'),s=await import('./modules/knowledge-mcp/service.js'),a=await import('./modules/knowledge-access/service.js'),lib=await import('./modules/library/service.js'),ingest=await import('./modules/knowledge-ingest/service.js'),{handleMcp}=await import('./modules/knowledge-mcp/protocol.js')
 try{for(const id of ['a','b'])db.prepare('INSERT INTO users VALUES(?,?,?,?)').run(id,id,'hash','date')
  const p=lib.addPage('a',{title:'Visible source'}),foreign=lib.addPage('b',{title:'Private foreign'}),hidden=lib.addPage('a',{title:'Not granted'}),d=await ingest.ingest('a',{kind:'quick-note',title:'Document',content:'Only selected information'})
  assert.equal(s.enabled('a'),false);assert.throws(()=>s.grant('a',{confirm:true,resources:['note:'+p.id]}));s.configure('a',true,true)
  assert.throws(()=>s.grant('a',{confirm:true,resources:['note:'+foreign.id]}));const grant=s.grant('a',{confirm:true,resources:['note:'+p.id,'document:'+d.document.id]}),row=s.access(grant.token)
  assert.throws(()=>s.call(row,'get_note',{id:hidden.id}));assert.throws(()=>s.call(row,'get_note',{id:foreign.id}));assert.throws(()=>s.call(row,'delete_note',{id:p.id}));assert.equal((s.call(row,'list_notes',{}) as {total:number}).total,1)
  const doc=s.call(row,'get_document_extracted_text',{id:d.document.id}) as {text:string};assert.equal(doc.text,'Only selected information')
  const response=await handleMcp(new Request('http://127.0.0.1/mcp',{method:'POST',headers:{'content-type':'application/json',accept:'application/json, text/event-stream'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'get_note',arguments:{id:p.id}}})}),row)
  const payload=await response.json();assert.equal(response.status,200);assert.ok(JSON.stringify(payload).includes('Visible source'))
  s.configure('a',true,false);assert.throws(()=>s.access(grant.token));s.configure('a',true,true);a.revoke('a',grant.id);assert.throws(()=>s.access(grant.token));assert.throws(()=>s.call(row,'list_notes',{}))
 }finally{db.close();if(resolve(dir).startsWith(resolve(tmpdir())+sep))rmSync(dir,{recursive:true,force:true})}
})
