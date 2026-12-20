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
      const accounts = Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='github_sync_accounts'").get())
      const profiles = Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='github_sync_profiles'").get())
      const users = db
        .prepare(profiles ? `SELECT id,username FROM users WHERE id NOT IN
          (SELECT local_user_id FROM github_sync_profiles WHERE local_user_id<>root_user_id) ORDER BY created_at,id` : accounts ? `SELECT id,username FROM users WHERE id NOT IN
          (SELECT local_user_id FROM github_sync_accounts WHERE local_user_id<>root_user_id) ORDER BY created_at,id` : 'SELECT id, username FROM users ORDER BY created_at, id')
        .all() as Profile[]
      const selected = (owner: Profile) => {
        if (!accounts) return owner
        return (db.prepare(`SELECT u.id,u.username FROM users u JOIN github_sync_profile_selection s ON s.active_user_id=u.id WHERE s.root_user_id=?`).get(owner.id) as Profile | undefined) || owner
      }
      if (ownerId) {
        const owner = users.find((user) => user.id === ownerId)
        if (!owner) throw Error('CATSTUDY_LOCAL_OWNER_ID does not identify an existing owner')
        return selected(owner)
      }
      if (users.length > 1)
        throw Error('Multiple owners: configure CATSTUDY_LOCAL_OWNER_ID explicitly')
      if (users.length === 1) return selected(users[0])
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
