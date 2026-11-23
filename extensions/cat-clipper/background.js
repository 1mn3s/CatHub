import {localBase,captureDOM} from './core.js'
chrome.runtime.onMessage.addListener((msg,sender,respond)=>{
 if(sender.id!==chrome.runtime.id||sender.url!==chrome.runtime.getURL('popup.html'))return
 void(async()=>{
  const {connection}=await chrome.storage.local.get('connection')
  if(msg.action==='capture'){
   const [tab]=await chrome.tabs.query({active:true,currentWindow:true});if(!tab?.id||!/^https?:/.test(tab.url||''))throw Error('Selecione uma aba HTTP(S)')
   const [{result}]=await chrome.scripting.executeScript({target:{tabId:tab.id},func:captureDOM,args:[msg.kind]})
   if(msg.kind==='screenshot')result.screenshot=await chrome.tabs.captureVisibleTab(tab.windowId,{format:'png'})
   return result
  }
  if(!connection)throw Error('Pareie a extensao primeiro')
  const base=localBase(connection.base),headers={Authorization:`Bearer ${connection.token}`,'X-Cat-Clipper':chrome.runtime.getURL('').slice(0,-1)}
  if(msg.action==='destinations'){const r=await fetch(base+'/capture-api/destinations',{headers,credentials:'omit'});const b=await r.json();if(!r.ok)throw Error(b.error);return b}
  if(msg.action==='save'){
   let body;const metadata={...msg.document};delete metadata.screenshot
   if(msg.document.screenshot){const data=msg.document.screenshot;if(!/^data:image\/png;base64,[a-zA-Z0-9+/=]+$/.test(data)||data.length>28*1024*1024)throw Error('Screenshot invalido');const binary=atob(data.split(',')[1]);const bytes=Uint8Array.from(binary,c=>c.charCodeAt(0));body=new FormData();body.append('file',new Blob([bytes],{type:'image/png'}),'capture.png');body.append('metadata',JSON.stringify(metadata))}
   else{headers['Content-Type']='application/json';body=JSON.stringify(metadata)}
   const r=await fetch(base+'/capture-api',{method:'POST',headers,body,credentials:'omit'}),b=await r.json();if(!r.ok)throw Error(b.error);return b
  }
  throw Error('Acao nao suportada')
 })().then(result=>respond({result}),e=>respond({error:e.message}));return true
})
