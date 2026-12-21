import { test } from 'node:test'
import assert from 'node:assert/strict'
import Database from 'better-sqlite3'
import { baseline } from './persistence/migrations/001-v1.js'
import { migrate, migrations } from './persistence/migrations/index.js'

test('banco das branches chat/knowledge V15 inicia sem reescrever histórico ou dados', () => {
  const db = new Database(':memory:')
  try {
    db.pragma('foreign_keys = ON')
    migrate(db, migrations.slice(0, 15))
    db.prepare('INSERT INTO users VALUES(?,?,?,?)').run('owner', 'fixture', 'hash', '2026-01-01')
    db.prepare('INSERT INTO chat_conversations VALUES(?,?,?,?,?,?,?)').run(
      'chat',
      'owner',
      'Conversa preservada',
      'local',
      0,
      'date',
      'date'
    )
    db.prepare(
      'INSERT INTO knowledge_documents(id,user_id,kind,title,imported_at,updated_at,sha256) VALUES(?,?,?,?,?,?,?)'
    ).run('document', 'owner', 'pdf', 'Documento preservado', 'date', 'date', 'sha256')
    const dataSnapshot = () =>
      ['chat_conversations', 'knowledge_documents', 'knowledge_fts'].map((table) =>
        // Compare the pre-existing fields; additive columns are allowed by later migrations.
        db.prepare(`SELECT ${table === 'chat_conversations' ? 'id,user_id,title,model,archived,created_at,updated_at' : '*'} FROM ${table}`).all()
      )
    const beforeData = dataSnapshot()
    migrate(db)
    assert.equal(
      (db.prepare('SELECT MAX(version) version FROM schema_migrations').get() as { version: number }).version,
      migrations.at(-1)?.version
    )
    const afterV16 = [
      db.prepare('SELECT * FROM schema_migrations').all(),
      ...dataSnapshot()
    ]
    assert.deepEqual(dataSnapshot(), beforeData)
    assert.equal((db.prepare('SELECT notebook_id FROM chat_conversations WHERE id=?').get('chat') as { notebook_id: string | null }).notebook_id, null)
    migrate(db)
    assert.deepEqual(
      [db.prepare('SELECT * FROM schema_migrations').all(), ...dataSnapshot()],
      afterV16
    )
    assert.deepEqual(db.pragma('foreign_key_check'), [])
    const nextFuture = migrations.length + 1
    db.prepare('INSERT INTO schema_migrations VALUES(?,?,?)').run(
      nextFuture,
      'unknown_future_version',
      'date'
    )
    assert.throws(() => migrate(db), /incompatível/)
    assert.equal(
      (db.prepare('SELECT COUNT(*) n FROM schema_migrations').get() as { n: number }).n,
      nextFuture
    )
  } finally {
    db.close()
  }
})

test('conexão de nuvem existente preserva a chave e começa com sincronização automática desativada', () => {
  const db = new Database(':memory:')
  try {
    db.pragma('foreign_keys = ON')
    migrate(db, migrations.slice(0, 28))
    db.prepare('INSERT INTO users VALUES(?,?,?,?)').run('owner', 'fixture', 'hash', '2026-01-01')
    db.prepare('INSERT INTO cloud_sync_config(user_id,project_url,publishable_key,owner_id,email,secret_blob) VALUES(?,?,?,?,?,?)')
      .run('owner', 'https://fixture.supabase.co', 'public-key', 'auth-owner', 'owner@example.test', 'legacy-encrypted-secret')
    migrate(db)
    const connection = db.prepare('SELECT secret_blob,owner_id,auto_sync_enabled FROM cloud_sync_config WHERE user_id=?').get('owner')
    assert.deepEqual(connection, { secret_blob: 'legacy-encrypted-secret', owner_id: 'auth-owner', auto_sync_enabled: 0 })
  } finally { db.close() }
})

test('migração adota banco V1 e preserva usuários, sessões, páginas e uploads', () => {
  const db = new Database(':memory:')
  try {
    db.pragma('foreign_keys = ON')
    baseline.up(db)
    db.prepare('INSERT INTO users VALUES(?,?,?,?)').run(
      'u',
      'fixture',
      'hash-fixture',
      '2026-01-01'
    )
    db.prepare('INSERT INTO sessions VALUES(?,?,?)').run('token-fixture', 'u', 9999999999999)
    db.prepare('INSERT INTO pages VALUES(?,?,?,?,?,?,?,?,?,?)').run(
      'p',
      'u',
      null,
      'Nota antiga',
      '{"type":"doc"}',
      'texto',
      '["tag"]',
      1,
      '2026-01-01',
      '2026-01-02'
    )
    db.prepare('INSERT INTO pages VALUES(?,?,?,?,?,?,?,?,?,?)').run(
      'child',
      'u',
      'p',
      'Filha',
      '{"type":"doc"}',
      '',
      '[]',
      0,
      '2026-01-01',
      '2026-01-02'
    )
    db.prepare('INSERT INTO uploads VALUES(?,?,?,?,?,?,?)').run(
      'img',
      'u',
      'original.png',
      'stored.png',
      'image/png',
      12,
      '2026-01-01'
    )
    const snapshot = () =>
      ['users', 'sessions', 'pages', 'uploads'].map((table) =>
        db.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all()
      )
    const before = snapshot()
    migrate(db)
    migrate(db)
    const expectedAfter = before.map((rows, idx) =>
      idx === 2 ? rows.map((row) => ({ ...(row as Record<string, unknown>), version: 1 })) : rows
    )
    assert.deepEqual(snapshot(), expectedAfter)
    assert.deepEqual(
      db.prepare('SELECT version,name FROM schema_migrations ORDER BY version').all(),
      migrations.map(({ version, name }) => ({ version, name }))
    )
    assert.equal(
      (
        db.prepare("SELECT COUNT(*) n FROM curriculum_items WHERE user_id='u'").get() as {
          n: number
        }
      ).n,
      18
    )
    db.prepare("DELETE FROM curriculum_items WHERE user_id='u'").run()
    migrate(db)
    assert.equal(
      (
        db.prepare("SELECT COUNT(*) n FROM curriculum_items WHERE user_id='u'").get() as {
          n: number
        }
      ).n,
      0
    )
    assert.deepEqual(db.pragma('foreign_key_check'), [])
  } finally {
    db.close()
  }
})

test('banco novo recebe baseline; falha desfaz esquema e registro da nova migração', () => {
  const db = new Database(':memory:')
  try {
    migrate(db)
    assert.throws(
      () =>
        migrate(db, [
          ...migrations,
          {
            version: migrations.length + 1,
            name: 'failure',
            up(conn) {
              conn.exec('CREATE TABLE should_rollback(id TEXT)')
              throw Error('failure fixture')
            }
          }
        ]),
      /failure fixture/
    )
    assert.equal(
      db.prepare("SELECT name FROM sqlite_master WHERE name='should_rollback'").get(),
      undefined
    )
    assert.equal(
      (db.prepare('SELECT COUNT(*) n FROM schema_migrations').get() as { n: number }).n,
      migrations.length
    )
    assert.throws(() => migrate(db, []), /incompatível/)
    assert.throws(() => migrate(db, [{ version: 2, name: 'gap', up() {} }]), /Sequência/)
  } finally {
    db.close()
  }
})

test('migração 036 migra páginas pré-existentes com referências a uploads e assets sem travar conexão SQLite', () => {
  const db = new Database(':memory:')
  try {
    db.pragma('foreign_keys = ON')
    migrate(db, migrations.slice(0, 35))
    db.prepare('INSERT INTO users VALUES(?,?,?,?)').run('owner', 'fixture', 'hash', '2026-01-01')
    const uploadUrl = '/api/uploads/11111111-2222-3333-4444-555555555555'
    const assetUrl = '/api/workspace/assets/asset_abc-123'
    db.prepare(
      'INSERT INTO pages(id,user_id,parent_id,title,content_json,plain_text,tags_json,pinned,created_at,updated_at,version) VALUES(?,?,?,?,?,?,?,?,?,?,?)'
    ).run(
      'p-att',
      'owner',
      null,
      'Nota com anexos',
      JSON.stringify({
        type: 'doc',
        content: [
          { type: 'image', attrs: { src: uploadUrl } },
          { type: 'image', attrs: { src: assetUrl } }
        ]
      }),
      'anexos',
      '[]',
      0,
      '2026-01-01',
      '2026-01-02',
      1
    )
    migrate(db)
    const refs = db
      .prepare(
        'SELECT user_id, url, page_id FROM page_attachment_refs WHERE page_id=? ORDER BY url'
      )
      .all('p-att')
    assert.deepEqual(refs, [
      { user_id: 'owner', url: uploadUrl, page_id: 'p-att' },
      { user_id: 'owner', url: assetUrl, page_id: 'p-att' }
    ])
    assert.deepEqual(db.pragma('foreign_key_check'), [])
  } finally {
    db.close()
  }
})
