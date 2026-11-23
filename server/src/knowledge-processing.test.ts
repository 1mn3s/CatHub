import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,existsSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve,sep} from 'node:path'
import {EventEmitter} from 'node:events'
import type {Worker} from 'node:worker_threads'
function pdf(text:string){const chunks=['%PDF-1.4\n'],offsets=[0];const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 300] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',`<< /Length ${Buffer.byteLength(text?`BT /F1 24 Tf 40 200 Td (${text}) Tj ET`:'')} >>\nstream\n${text?`BT /F1 24 Tf 40 200 Td (${text}) Tj ET`:''}\nendstream`];objects.forEach((o,i)=>{offsets.push(Buffer.byteLength(chunks.join('')));chunks.push(`${i+1} 0 obj\n${o}\nendobj\n`)});const xref=Buffer.byteLength(chunks.join(''));chunks.push(`xref\n0 6\n0000000000 65535 f \n${offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);return Buffer.from(chunks.join(''))}
function scannedPDF(jpeg:Buffer){
 const stream=Buffer.from('q 600 0 0 132 0 0 cm /Im0 Do Q')
 const objects=[Buffer.from('<< /Type /Catalog /Pages 2 0 R >>'),Buffer.from('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'),Buffer.from('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 132] /Resources << /XObject << /Im0 6 0 R >> >> /Contents 5 0 R >>'),Buffer.from('<< >>'),Buffer.concat([Buffer.from(`<< /Length ${stream.length} >>\nstream\n`),stream,Buffer.from('\nendstream')]),Buffer.concat([Buffer.from(`<< /Type /XObject /Subtype /Image /Width 1000 /Height 220 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`),jpeg,Buffer.from('\nendstream')])]
 const chunks=[Buffer.from('%PDF-1.4\n')],offsets:number[]=[]
 objects.forEach((b,i)=>{offsets.push(chunks.reduce((n,c)=>n+c.length,0));chunks.push(Buffer.from(`${i+1} 0 obj\n`),b,Buffer.from('\nendobj\n'))})
 const xref=chunks.reduce((n,c)=>n+c.length,0);chunks.push(Buffer.from(`xref\n0 7\n0000000000 65535 f \n${offsets.map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')}trailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`));return Buffer.concat(chunks)
}
test('FTS and processing: incremental isolation, trashed/restored sources, PDF, cancellation, timeout and memory failure',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'cat-ocr-'));process.env.DATA_DIR=dir
 const {db}=await import('./persistence/connection.js'),ingest=await import('./modules/knowledge-ingest/service.js'),repo=await import('./modules/knowledge-ingest/repository.js'),processing=await import('./modules/knowledge-processing/service.js'),fts=await import('./modules/knowledge-search/service.js'),lib=await import('./modules/library/service.js'),trash=await import('./modules/knowledge/service.js')
 async function wait(uid:string,id:string){for(let i=0;i<300;i++){const j=processing.job(uid,id);if(j?.state!=='running')return j;await new Promise(r=>setTimeout(r,100))}throw Error('job did not complete')}
 try{
  for(const u of ['a','b'])db.prepare('INSERT INTO users VALUES(?,?,?,?)').run(u,u,'hash','date')
  const p=lib.addPage('a',{title:'Knowledge relevance'});lib.editPage(p.id,'a',{content:{type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'local privacy searchable'}]}]}})
  assert.equal(fts.search('a',{q:'"local privacy"'}).total,1);assert.equal(fts.search('b',{q:'privacy'}).total,0)
  trash.trashPage('a',p.id);assert.equal(fts.search('a',{q:'privacy'}).total,0);trash.recoverTrash('a',p.id);assert.equal(fts.search('a',{q:'privacy',folder:p.id,limit:'1'}).total,1)
  const doc=await ingest.ingest('a',{kind:'pdf',title:'Textual PDF'},new File([pdf('PDF LOCAL KNOWLEDGE')],'fixture.pdf',{type:'application/pdf'}))
  processing.start('a',doc.document.id,{mode:'text',confirm:true});const result=await wait('a',doc.document.id);assert.equal(result?.state,'done',result?.error);assert.ok(repo.document('a',doc.document.id)?.extracted_text.includes('PDF LOCAL KNOWLEDGE'));assert.equal(fts.search('a',{q:'"PDF LOCAL"',kind:'pdf'}).total,1)
  assert.throws(()=>processing.start('b',doc.document.id,{mode:'text',confirm:true}));assert.throws(()=>processing.start('a',doc.document.id,{mode:'ocr',language:'jpn',confirm:true}))
  const scan=await ingest.ingest('a',{kind:'pdf',title:'Scan'},new File([pdf('')],'scan.pdf',{type:'application/pdf'}));processing.start('a',scan.document.id,{mode:'text',confirm:true});await wait('a',scan.document.id);assert.equal(repo.document('a',scan.document.id)?.status,'needs-ocr')
  processing.start('a',scan.document.id,{mode:'text',confirm:true});processing.cancel('a',scan.document.id);assert.equal(processing.job('a',scan.document.id)?.state,'cancelled')
  await new Promise(r=>setTimeout(r,100))
  const fake=()=>{const emitter=new EventEmitter();return Object.assign(emitter,{terminate:async()=>0}) as unknown as Worker}
  processing.start('a',scan.document.id,{mode:'text',confirm:true},{workerFactory:fake,timeoutMs:10});await new Promise(r=>setTimeout(r,50));assert.match(processing.job('a',scan.document.id)?.error||'',/limite/)
  let memory!:Worker;processing.start('a',scan.document.id,{mode:'text',confirm:true},{workerFactory:()=>memory=fake()});memory.emit('error',new Error('heap memory limit'));assert.match(processing.job('a',scan.document.id)?.error||'',/Memoria/)
  fts.rebuild('a','RECONSTRUIR');assert.equal(fts.search('a',{q:'privacy'}).total,1);assert.equal(fts.search('a',{q:'privacy',offset:'1'}).results.length,0)
  await t.test('real offline image OCR using existing local English traineddata',async t=>{const lang='C:/Program Files/Tesseract-OCR/tessdata/eng.traineddata';if(!existsSync(lang)){t.skip('No local English traineddata installed; no download allowed');return}
   await processing.installLanguage('a','eng',new File([readFileSync(lang)],'eng.traineddata'),'INSTALL');assert.equal(processing.languages('b').some(l=>l.available),false)
   const {createCanvas}=await import('@napi-rs/canvas');const c=createCanvas(1000,220),ctx=c.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,1000,220);ctx.fillStyle='black';ctx.font='54px Arial';ctx.fillText('HELLO CAT KNOWLEDGE',30,120)
   const image=await ingest.ingest('a',{kind:'image',title:'OCR'},new File([new Uint8Array(c.toBuffer('image/png'))],'ocr.png',{type:'image/png'}));processing.start('a',image.document.id,{mode:'ocr',language:'eng',confirm:true});const j=await wait('a',image.document.id);assert.equal(j?.state,'done',j?.error);assert.match(repo.document('a',image.document.id)?.extracted_text||'',/HELLO CAT/i)
   const scanned=await ingest.ingest('a',{kind:'pdf',title:'Scanned PDF'},new File([new Uint8Array(scannedPDF(c.toBuffer('image/jpeg')))],'scanned.pdf',{type:'application/pdf'}));processing.start('a',scanned.document.id,{mode:'ocr',language:'eng',confirm:true});const scanJob=await wait('a',scanned.document.id);assert.equal(scanJob?.state,'done',scanJob?.error);assert.match(repo.document('a',scanned.document.id)?.extracted_text||'',/HELLO CAT/i)
  })
  assert.deepEqual(db.pragma('foreign_key_check'),[])
 }finally{db.close();if(resolve(dir).startsWith(resolve(tmpdir())+sep))rmSync(dir,{recursive:true,force:true})}
})
