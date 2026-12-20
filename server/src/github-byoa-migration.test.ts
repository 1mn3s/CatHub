import { test } from 'node:test'
import assert from 'node:assert/strict'
import Database from 'better-sqlite3'
import { migrate, migrations } from './persistence/migrations/index.js'

test('BYOA migration preserves library/history and disables the former shared provider',()=>{
  const db=new Database(':memory:')
  try {
    db.pragma('foreign_keys = ON')
    migrate(db,migrations.slice(0,38))
    db.prepare('INSERT INTO users(id,username,password_hash,created_at) VALUES(?,?,?,?)').run('owner','fixture','not-a-password','2026-01-01')
    db.prepare('INSERT INTO users(id,username,password_hash,created_at) VALUES(?,?,?,?)').run('second','second','not-a-password','2026-01-01')
    db.prepare('INSERT INTO pages(id,user_id,title,content_json,plain_text,tags_json,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)').run('old-note','owner','Preserved','{}','private note','[]','date','date')
    db.prepare('INSERT INTO github_sync_config(user_id,provider,repository,device_id,baseline_json,confirmed_head) VALUES(?,?,?,?,?,?)').run('owner','github','owner/notes','device-old','{"old-note":"baseline"}','old-head')
    db.prepare('INSERT INTO github_sync_accounts(root_user_id,account_id,local_user_id,login) VALUES(?,?,?,?)').run('owner','101','owner','owner')
    db.prepare('INSERT INTO github_sync_accounts(root_user_id,account_id,local_user_id,login) VALUES(?,?,?,?)').run('owner','102','second','second')
    db.prepare('INSERT INTO github_sync_conflicts(id,user_id,note_id,local_json,remote_json,remote_hash) VALUES(?,?,?,?,?,?)').run('conflict','owner','old-note','{}','{}','hash')
    db.prepare('INSERT INTO note_snapshots(id,page_id,user_id,title,content_json,plain_text,reason,created_at) VALUES(?,?,?,?,?,?,?,?)').run('revision','old-note','owner','Old title','{}','old note','manual','date')
    const before=['pages','note_snapshots','github_sync_conflicts'].map(table=>db.prepare(`SELECT * FROM ${table}`).all())
    migrate(db)
    const config=db.prepare('SELECT * FROM github_sync_config WHERE user_id=?').get('owner') as {provider:string;baseline_json:string;confirmed_head:string}
    assert.equal(config.provider,'none')
    assert.equal(config.baseline_json,'{"old-note":"baseline"}'); assert.equal(config.confirmed_head,'old-head')
    assert.deepEqual(['pages','note_snapshots','github_sync_conflicts'].map(table=>db.prepare(`SELECT * FROM ${table}`).all()),before)
    assert.equal((db.prepare('SELECT count(*) AS n FROM github_sync_app_config').get() as {n:number}).n,0)
    assert.equal((db.prepare('SELECT root_user_id FROM github_sync_profiles WHERE local_user_id=?').get('second') as {root_user_id:string}).root_user_id,'owner')
  } finally {db.close()}
})
