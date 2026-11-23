export function localBase(value){const u=new URL(value);if(u.protocol!=='http:'||!['127.0.0.1','localhost'].includes(u.hostname)||u.username||u.password||u.pathname!=='/'||u.search||u.hash)throw Error('Use http://127.0.0.1:8787 ou localhost, sem caminhos');return u.origin}
// Original extraction: only the active document, executed on a user action.
export function captureDOM(kind){
 if(!['http:','https:'].includes(location.protocol))throw Error('Abra uma pagina HTTP(S)')
 const selected=window.getSelection()?.toString()||''
 const root=kind==='article'?(document.querySelector('article,main,[role="main"]')||document.body):document.body
 const clone=root.cloneNode(true);clone.querySelectorAll('script,style,noscript,iframe,form,input,textarea,select,button,nav,footer,[hidden],[aria-hidden="true"]').forEach(n=>n.remove())
 const content=kind==='selection'?selected:kind==='bookmark'||kind==='quick-note'?'':clone.textContent.replace(/\s+/g,' ').trim().slice(0,1000000)
 return {kind:kind==='screenshot'?'image':kind,title:document.title.slice(0,200)||'Captura',description:'',url:location.href,canonicalUrl:document.querySelector('link[rel="canonical"]')?.href||'',author:document.querySelector('meta[name="author"]')?.content||'',publishedAt:document.querySelector('meta[property="article:published_time"]')?.content||'',content}
}
