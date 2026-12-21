// Reproducible scan benchmark against a release ref, using synthetic libraries.
// Copies source only; never imports a real library, .env, auth or credentials.
import { cpSync, mkdirSync, mkdtempSync, writeFileSync, symlinkSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { spawn, execFileSync } from 'node:child_process'
import { once } from 'node:events'

const project=resolve(import.meta.dirname,'../..')
const baselineRef=process.argv[2] || 'v1.12.1'
const baselineCommit=execFileSync('git',['rev-parse','--verify',`${baselineRef}^{commit}`],{cwd:project,encoding:'utf8'}).trim()
const root=mkdtempSync(join(tmpdir(),'cathub-scan-bench-'))
const source=join(root,'source'), fixture='server/scripts/github-sync-test-device.mjs'
mkdirSync(join(source,'server/scripts'),{recursive:true})
cpSync(join(project,'server/src'),join(source,'server/src'),{recursive:true})
cpSync(join(project,fixture),join(source,fixture))
writeFileSync(join(source,'package.json'),'{"type":"module"}')
symlinkSync(join(project,'node_modules'),join(source,'node_modules'),'junction')
const tracked=['attachment-policy.ts','repository.ts','routes.ts','service.ts','transport.ts','types.ts']
for (const file of tracked) {
  const path=`server/src/modules/github-sync/${file}`
  writeFileSync(join(source,path),execFileSync('git',['show',`${baselineCommit}:${path}`],{cwd:project,maxBuffer:4*1024*1024}))
}
async function run(label, script) {
  const data=join(root,label,'data')
  mkdirSync(data,{recursive:true})
  const child=spawn(process.execPath,['--expose-gc','--import','tsx',script],{
    cwd:source,windowsHide:true,stdio:['ignore','pipe','pipe','ipc'],
    env:{PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,TEMP:process.env.TEMP,
      CATSTUDY_MODE:'PERSONAL_LOCAL',CATSTUDY_LOCAL_OWNER_ID:'synthetic-test-user',DATA_DIR:data,UPLOAD_DIR:join(data,'uploads'),CATHUB_GITHUB_SYNC_DIR:join(root,label,'private'),CATHUB_GITHUB_SESSION_ONLY:'1'}
  })
  let serial=0, logs='', readyResolve, readyReject
  const pending=new Map(), ready=new Promise((res,rej)=>{readyResolve=res;readyReject=rej})
  child.stdout.on('data',b=>logs+=b);child.stderr.on('data',b=>logs+=b)
  child.on('exit',code=>{if(code){const e=Error(`Synthetic benchmark failed: ${logs}`);readyReject(e);for(const p of pending.values())p.reject(e)}})
  child.on('message',m=>{
    if(m.ready){readyResolve();return}
    if(m.fetch) throw Error('Benchmark attempted network access')
    const p=pending.get(m.rpc);if(!p)return;pending.delete(m.rpc);m.error?p.reject(Error(m.error.message)):p.resolve(m.result)
  })
  const rpc=(action,data)=>new Promise((resolve,reject)=>{const id=++serial;pending.set(id,{resolve,reject});child.send({rpc:id,action,data})})
  try {
    await ready
    // 34 notes, identical 2 MiB PNG repeated twice in each note. Each raw JSON
    // stays below the old 8 MiB gate, so both versions do equivalent work.
    for(let i=0;i<34;i++)await rpc('seedSynthetic',{id:`bench-${i}`,kind:'images',size:2*1024*1024,count:2})
    const cold=await rpc('benchScan'), warm=await rpc('benchScan')
    await rpc('stop');await once(child,'exit')
    return {label,cold,warm}
  } finally {if(child.connected)child.kill()}
}
try {
  const before=await run('before',join(source,fixture))
  // Copy current source into the isolated project too, avoiding real .env files.
  cpSync(join(project,'server/src'),join(source,'server/src'),{recursive:true})
  const after=await run('after',join(source,fixture))
  console.log(JSON.stringify({baselineCommit,node:process.version,platform:process.platform,workload:'34 synthetic notes, two identical 2 MiB images per note',maxRSSUnit:'KiB',before,after},null,2))
} finally {
  if (!resolve(root).startsWith(resolve(tmpdir())+'\\') && !resolve(root).startsWith(resolve(tmpdir())+'/')) throw Error('Unsafe temporary directory')
  rmSync(root,{recursive:true,force:true})
}
