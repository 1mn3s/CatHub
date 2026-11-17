import { randomUUID } from 'node:crypto'
import type Database from 'better-sqlite3'

type Profile = { id: string; username: string }
export function resolveLocalProfile(
  db: Database.Database,
  ownerId: string,
  seed: (id: string) => void
): Profile {
  return db
    .transaction(() => {
      const users = db
        .prepare('SELECT id, username FROM users ORDER BY created_at, id')
        .all() as Profile[]
      if (ownerId) {
        const owner = users.find((user) => user.id === ownerId)
        if (!owner) throw Error('CATSTUDY_LOCAL_OWNER_ID does not identify an existing owner')
        return owner
      }
      if (users.length > 1)
        throw Error('Multiple owners: configure CATSTUDY_LOCAL_OWNER_ID explicitly')
      if (users.length === 1) return users[0]
      const profile = { id: randomUUID(), username: 'Perfil local' }
      // Intentionally not a password hash. Existing owners retain their credentials.
      db.prepare('INSERT INTO users(id,username,password_hash,created_at) VALUES(?,?,?,?)').run(
        profile.id,
        profile.username,
        '!personal-local!',
        new Date().toISOString()
      )
      seed(profile.id)
      return profile
    })
    .immediate()
}
