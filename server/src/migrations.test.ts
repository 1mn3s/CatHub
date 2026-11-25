import { test } from 'node:test'
import assert from 'node:assert/strict'
import Database from 'better-sqlite3'
import { baseline } from './persistence/migrations/001-v1.js'
import { migrate, migrations } from './persistence/migrations/index.js'

test('banco das branches chat/knowledge V15 inicia sem reescrever histórico ou dados', () => {
  const db = new Database(':memory:')
  try {
    db.pragma('foreign_keys = ON')
    migrate(db)
    assert.equal(migrations.at(-1)?.version, 15)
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
    const snapshot = () =>
      ['schema_migrations', 'chat_conversations', 'knowledge_documents', 'knowledge_fts'].map(
        (table) => db.prepare(`SELECT * FROM ${table}`).all()
      )
    const before = snapshot()
    migrate(db)
    migrate(db)
    assert.deepEqual(snapshot(), before)
    assert.deepEqual(db.pragma('foreign_key_check'), [])
    db.prepare('INSERT INTO schema_migrations VALUES(?,?,?)').run(
      16,
      'unknown_future_version',
      'date'
    )
    assert.throws(() => migrate(db), /incompatível/)
    assert.equal(
      (db.prepare('SELECT COUNT(*) n FROM schema_migrations').get() as { n: number }).n,
      16
    )
  } finally {
    db.close()
  }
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
    assert.deepEqual(snapshot(), before)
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
