import { McpControls } from './McpControls'
import { ProcessingControls } from './ProcessingControls'
import {KnowledgeSearch} from './KnowledgeSearch'
import { CapturePairing } from './CapturePairing'
import { useEffect, useState } from 'react'
import { api, download } from '../../api'
import { Dialog } from '../../components/Dialog'
import './knowledge.css'
export type KnowledgeDocument = {id:string;title:string;kind:string;description:string;url:string;canonical_url:string;author:string;imported_at:string;status:string;error:string;extracted_text:string;preview?:string;file_id:string|null;tags:string[];pageIds:string[];text_origin:string}
export function KnowledgeWorkspace({onClose}:{onClose:()=>void}){
 const [items,setItems]=useState<KnowledgeDocument[]>([]),[selected,setSelected]=useState<KnowledgeDocument|null>(null)
 const [trash,setTrash]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[title,setTitle]=useState(''),[body,setBody]=useState(''),[offset,setOffset]=useState(0),[total,setTotal]=useState(0)
 async function load(){const r=await api<{documents:KnowledgeDocument[];total:number}>(`/knowledge/documents?trash=${trash}&offset=${offset}`);setItems(r.documents);setTotal(r.total)}
 useEffect(()=>{void load().catch(e=>setError(e.message))},[trash,offset])
 async function run(action:()=>Promise<unknown>){setBusy(true);setError('');try{await action();await load()}catch(e){setError(e instanceof Error?e.message:'Falha na operação')}finally{setBusy(false)}}
 return <Dialog labelledBy="intelligence-title" className="intelligence-dialog" onClose={onClose} busy={busy}>
  <div className="modal-heading"><h2 id="intelligence-title">Conhecimento</h2><button className="btn" disabled={busy} onClick={onClose}>Fechar</button></div>
  <p>Capture e consulte documentos locais. Os arquivos permanecem neste dispositivo.</p>
  <nav className="knowledge-actions" aria-label="Áreas de conhecimento"><button className="btn" onClick={()=>{setTrash(false);setOffset(0)}}>Documentos e capturas</button><button className="btn" onClick={()=>{setTrash(true);setOffset(0)}}>Lixeira de documentos</button></nav>
  {error&&<p role="alert">{error}</p>}
  {!trash&&<section className="knowledge-import"><h3>Importar documento</h3><label>Arquivo PDF, imagem ou texto (até 20 MiB)<input type="file" disabled={busy} accept=".pdf,.png,.jpg,.jpeg,.webp,.gif,.txt,.md" onChange={e=>{const file=e.target.files?.[0];if(file)void run(async()=>{const data=new FormData();data.append('file',file);data.append('metadata',JSON.stringify({kind:'text',title:file.name}));await api('/knowledge/documents',{method:'POST',body:data})});e.target.value=''}}/></label>
   <h3>Anotação rápida</h3><label>Título<input value={title} maxLength={200} onChange={e=>setTitle(e.target.value)}/></label><label>Texto<textarea value={body} maxLength={1000000} onChange={e=>setBody(e.target.value)}/></label><button className="btn" disabled={busy||!title.trim()||!body.trim()} onClick={()=>void run(async()=>{await api('/knowledge/documents',{method:'POST',body:JSON.stringify({kind:'quick-note',title,content:body})});setTitle('');setBody('')})}>Salvar captura</button></section>}
  <div className="knowledge-documents">{items.map(d=><article key={d.id}><button className="option-line" disabled={busy} onClick={()=>void run(async()=>setSelected((await api<{document:KnowledgeDocument}>(`/knowledge/documents/${d.id}`)).document))}>{d.title}</button><p>{d.kind} · {new Date(d.imported_at).toLocaleString()} · {d.status}</p><p>{d.preview}</p><div className="knowledge-actions">{trash?<><button className="btn" disabled={busy} onClick={()=>void run(()=>api(`/knowledge/documents/${d.id}/restore`,{method:'POST'}))}>Restaurar</button><button className="btn danger" disabled={busy} onClick={()=>{if(prompt('Digite EXCLUIR para apagar definitivamente')==='EXCLUIR')void run(()=>api(`/knowledge/documents/${d.id}/purge`,{method:'POST',body:JSON.stringify({confirmation:'EXCLUIR'})}))}}>Excluir definitivamente</button></>:<button className="btn" disabled={busy} onClick={()=>void run(()=>api(`/knowledge/documents/${d.id}`,{method:'DELETE'}))}>Enviar à lixeira</button>}</div></article>)}</div>
  {!items.length&&<p>Nenhum documento nesta área.</p>}<div className="knowledge-actions"><button className="btn" disabled={!offset} onClick={()=>setOffset(v=>Math.max(0,v-30))}>Anterior</button><span>{offset+items.length} de {total}</span><button className="btn" disabled={offset+30>=total} onClick={()=>setOffset(v=>v+30)}>Próxima</button></div>
  {selected&&<section className="knowledge-detail"><h3>{selected.title}</h3><p>{selected.kind} · {selected.text_origin||'Texto ainda não extraído'}</p><p>{selected.description}</p>{selected.error&&<p role="alert">{selected.error}</p>}{selected.url&&<a href={selected.url} target="_blank" rel="noreferrer">Origem</a>}<pre>{selected.extracted_text||'Processamento pendente'}</pre>{selected.file_id&&<button className="btn" onClick={()=>void run(()=>download(`/knowledge/documents/${selected.id}/file`,selected.title))}>Baixar original</button>}<button className="btn" onClick={()=>setSelected(null)}>Fechar documento</button></section>}
  <ProcessingControls document={selected} onChanged={async()=>{await load();if(selected)setSelected((await api<{document:KnowledgeDocument}>(`/knowledge/documents/${selected.id}`)).document)}}/>
  <KnowledgeSearch onOpen={hit=>{if(hit.kind==='note'){window.dispatchEvent(new CustomEvent('cat-open-note',{detail:hit.id}));onClose()}else void run(async()=>setSelected((await api<{document:KnowledgeDocument}>(`/knowledge/documents/${hit.id}`)).document))}}/>
  <McpControls/>
  <CapturePairing/>
  <section><h3>Backup com arquivos</h3><p>Inclui biblioteca, documentos e arquivos em um pacote com manifesto.</p><button className="btn" disabled={busy} onClick={()=>void run(()=>download('/knowledge/backup','cat-knowledge.tar'))}>Exportar pacote</button><label>Restaurar pacote<input type="file" accept=".tar" disabled={busy} onChange={e=>{const f=e.target.files?.[0];if(f&&confirm('Importar uma cópia deste pacote sem substituir os dados atuais?'))void run(()=>api('/knowledge/backup/import',{method:'POST',headers:{'Content-Type':'application/x-tar'},body:f}));e.target.value=''}}/></label></section>
 </Dialog>
}
