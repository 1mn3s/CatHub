import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve,sep} from 'node:path'
test('capture credentials: explicit pairing, hashed secret, expiration, revocation, scopes and audit limits',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'cat-access-'));process.env.DATA_DIR=dir
 const {db}=await import('./persistence/connection.js'),s=await import('./modules/knowledge-access/service.js')
 try{db.prepare('INSERT INTO users VALUES(?,?,?,?)').run('a','a','hash','date');const origin='chrome-extension://'+'a'.repeat(32)
 assert.throws(()=>s.issue('a',{scopes:['capture:write'],origin}));assert.throws(()=>s.issue('a',{confirm:true,scopes:['write:anything'],origin}))
 const token=s.issue('a',{confirm:true,scopes:['capture:write'],origin})
 assert.ok(!JSON.stringify(s.credentials('a')).includes(token.token));assert.throws(()=>s.authorize(token.token,'capture:write','https://evil.example'))
 assert.throws(()=>s.authorize(token.token,'mcp:read',origin));const row=s.authorize(token.token,'capture:write',origin);s.audit(row,'fixture')
 db.prepare('UPDATE knowledge_credentials SET expires_at=0 WHERE id=?').run(token.id);assert.throws(()=>s.authorize(token.token,'capture:write',origin))
 db.prepare('UPDATE knowledge_credentials SET expires_at=? WHERE id=?').run(Date.now()+3600000,token.id);s.revoke('a',token.id);assert.throws(()=>s.authorize(token.token,'capture:write',origin))
 }finally{db.close();if(resolve(dir).startsWith(resolve(tmpdir())+sep))rmSync(dir,{recursive:true,force:true})}
})
