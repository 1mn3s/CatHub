import { db } from './connection.js'
try {
  console.info(
    'Migrações aplicadas:',
    db.prepare('SELECT version, name FROM schema_migrations ORDER BY version').all()
  )
} finally {
  db.close()
}
