import {dirname,join} from 'node:path'
import {createRequire} from 'node:module'
import {parentPort,workerData} from 'node:worker_threads'
import {readFileSync} from 'node:fs'
const {filePath,mime,mode,language,languagePath}=workerData
// No URL, external font, language or image fetch is permitted in this worker.
globalThis.fetch=async()=>{throw Error('Network is disabled during document processing')}
async function main(){
 let ocr:any
 async function recognize(bytes:Uint8Array){
  const {imageSize}=await import('image-size');const size=imageSize(bytes);if(!size.width||!size.height||size.width*size.height>16000000)throw Error('Imagem excede 16 megapixels')
  if(!ocr){const {createWorker}=await import('tesseract.js');ocr=await createWorker(language,1,{cacheMethod:'none',langPath:dirname(languagePath),gzip:false,logger:m=>parentPort?.postMessage({progress:Math.min(.95,Number(m.progress)||0),stage:m.status})})}
  return (await ocr.recognize(Buffer.from(bytes))).data.text as string
 }
 try{
  const bytes=new Uint8Array(readFileSync(filePath));let text='',origin='pdf'
  if(mime==='application/pdf'){
   const {getDocument}=await import('pdfjs-dist/legacy/build/pdf.mjs')
   const loading=getDocument({data:bytes,standardFontDataUrl:join(dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json')),'standard_fonts')+'/',useSystemFonts:false,disableFontFace:true,maxImageSize:16000000,isOffscreenCanvasSupported:false,isImageDecoderSupported:false});const doc=await loading.promise
   try{if(doc.numPages>(mode==='ocr'?10:50))throw Error('PDF excede limite: 50 paginas de texto ou 10 paginas OCR')
    for(let i=1;i<=doc.numPages;i++){const page=await doc.getPage(i)
     if(mode==='ocr'){const {createCanvas}=await import('@napi-rs/canvas');const viewport=page.getViewport({scale:1.5});if(viewport.width*viewport.height>8000000)throw Error('Pagina excede limite de pixels');const canvas=createCanvas(Math.ceil(viewport.width),Math.ceil(viewport.height));await page.render({canvas:canvas as any,canvasContext:canvas.getContext('2d') as any,viewport}).promise;text+=await recognize(canvas.toBuffer('image/png'));origin='ocr'}
     else {const content=await page.getTextContent();text+=content.items.map((item:any)=>item.str||'').join(' ')}
     text+='\n';page.cleanup();if(text.length>1000000)throw Error('Texto excede um milhao de caracteres');parentPort?.postMessage({progress:i/doc.numPages,stage:`Pagina ${i}/${doc.numPages}`})
    }
   }finally{await loading.destroy()}
  }else{if(mode!=='ocr')throw Error('Imagem requer OCR explicito');text=await recognize(bytes);origin='ocr'}
  parentPort?.postMessage({done:true,text:text.normalize('NFC').replace(/\0/g,'').trim(),origin})
 }finally{await ocr?.terminate()}
}
main().catch(e=>parentPort?.postMessage({error:e instanceof Error?e.message:'Falha no processamento'}))
