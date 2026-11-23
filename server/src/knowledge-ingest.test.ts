import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,writeFileSync,readdirSync} from 'node:fs'
import tar from 'tar-stream'
import {Readable} from 'node:stream'
import {tmpdir} from 'node:os'
import {join,resolve,sep} from 'node:path'
test('ingest: ownership, verified MIME, deduplication, subtree visibility and recoverable file bundle',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'cat-ingest-'));process.env.DATA_DIR=dir
 const {db}=await import('./persistence/connection.js'),s=await import('./modules/knowledge-ingest/service.js'),r=await import('./modules/knowledge-ingest/repository.js'),backup=await import('./modules/knowledge-ingest/backup.js'),lib=await import('./modules/library/service.js'),core=await import('./modules/knowledge/service.js')
 try{
  for(const uid of ['a','b'])db.prepare('INSERT INTO users VALUES(?,?,?,?)').run(uid,uid,'hash','2026-01-01')
  const page=lib.addPage('a',{title:'Sources'})
  const d=await s.ingest('a',{kind:'article',title:'Fixture',url:'https://example.com/article',html:'<p>Safe text</p><script>evil()</script>',pageIds:[page.id]})
  assert.equal(d.document.extracted_text,'Safe text');assert.equal((await s.ingest('a',{kind:'article',title:'Duplicate',url:'https://example.com/article',content:'Safe text'})).duplicate,true)
  assert.throws(()=>s.requireDocument('b',d.document.id));await assert.rejects(()=>s.ingest('b',{kind:'quick-note',title:'Bad',content:'x',pageIds:[page.id]}))
  await assert.rejects(()=>s.ingest('a',{kind:'bookmark',title:'Bad',url:'file:///etc/passwd'}))
  await assert.rejects(()=>s.ingest('a',{kind:'image',title:'Spoof'},new File(['not an image'],'evil.png',{type:'image/png'})))
  const file=await s.ingest('a',{kind:'text',title:'Local text'},new File(['local document'],'../outside.txt',{type:'text/plain'}))
  assert.equal(s.readDocumentFile('a',file.document.id).bytes.toString(),'local document')
  core.trashPage('a',page.id);assert.throws(()=>s.requireDocument('a',d.document.id));core.recoverTrash('a',page.id);assert.equal(s.requireDocument('a',d.document.id).id,d.document.id)
  s.trashDocument('a',d.document.id);assert.throws(()=>s.purgeDocument('a',d.document.id,'EXCLUIR'));s.trashDocument('a',d.document.id,true)
  const result=await backup.importBundle('b',backup.exportBundle('a'));assert.equal(result.importedDocuments,2)
  const imported=r.documents('b').find(d=>d.kind==='text')!;assert.equal(s.readDocumentFile('b',imported.id).bytes.toString(),'local document');assert.notEqual(imported.file_id,file.document.file_id)
  const beforeFiles=readdirSync(s.FILE_DIR).sort(),beforeRows=r.allDocuments('b').length
  await assert.rejects(()=>backup.importBundle('b',backup.exportBundle('a')),'Duplicate bundle cannot overwrite existing documents')
  assert.equal(r.allDocuments('b').length,beforeRows);assert.deepEqual(readdirSync(s.FILE_DIR).sort(),beforeFiles)
  const hostile=tar.pack();hostile.entry({name:'../outside.txt'},'escape');hostile.finalize()
  await assert.rejects(()=>backup.importBundle('b',Readable.toWeb(hostile) as ReadableStream<Uint8Array>));assert.deepEqual(readdirSync(s.FILE_DIR).sort(),beforeFiles)
  await assert.rejects(()=>s.ingest('a',{kind:'text',title:'Too long'},new File(['x'.repeat(1000001)],'large.txt',{type:'text/plain'})))
  const f=r.file('a',file.document.file_id!)!;writeFileSync(s.filePath(f.id),'corrupted');assert.throws(()=>backup.exportBundle('a'));assert.throws(()=>s.readDocumentFile('a',file.document.id))
  assert.deepEqual(db.pragma('foreign_key_check'),[])
 }finally{db.close();if(resolve(dir).startsWith(resolve(tmpdir())+sep))rmSync(dir,{recursive:true,force:true})}
})
