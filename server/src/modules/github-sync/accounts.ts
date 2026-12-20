import { randomUUID } from 'node:crypto'
import { db } from '../../persistence/connection.js'
import { fail } from './types.js'

export type GitHubIdentity = { accountId: string; username: string }
export let profileSelectionEpoch = 0
export function profileRoot(userId: string) {
  return (db.prepare('SELECT root_user_id FROM github_sync_profiles WHERE local_user_id=?').get(userId) as {root_user_id:string} | undefined)?.root_user_id || accountBinding(userId)?.root_user_id || userId
}
export function listProfiles(userId: string) {
  const root = profileRoot(userId)
  return db.prepare(`SELECT u.id,u.username,a.account_id AS accountId,a.login FROM users u
    LEFT JOIN github_sync_profiles p ON p.local_user_id=u.id LEFT JOIN github_sync_accounts a ON a.local_user_id=u.id
    WHERE u.id=? OR p.root_user_id=? ORDER BY u.created_at,u.id`).all(root,root)
}
export function createProfile(userId: string) {
  const id = randomUUID(), root = profileRoot(userId), name = `Biblioteca GitHub ${id.slice(0,8)}`
  db.transaction(() => {
    db.prepare('INSERT INTO users(id,username,password_hash,created_at) VALUES(?,?,?,?)').run(id,name,'!personal-local!',new Date().toISOString())
    db.prepare('INSERT INTO curriculum_initialization(user_id) VALUES(?)').run(id)
    db.prepare('INSERT INTO github_sync_profiles(local_user_id,root_user_id) VALUES(?,?)').run(id,root)
  })()
  return id
}
export function selectProfile(origin: string, target: string) {
  const root = profileRoot(origin)
  if (selectedProfile(origin) !== origin) fail('PROFILE_CHANGED', 'A conta ativa mudou. Reabra o aplicativo.')
  if (profileRoot(target) !== root || !db.prepare('SELECT 1 FROM users WHERE id=?').get(target)) fail('PROFILE_NOT_FOUND', 'Perfil local não encontrado.', 404)
  db.prepare(`INSERT INTO github_sync_profile_selection(root_user_id,active_user_id) VALUES(?,?)
    ON CONFLICT(root_user_id) DO UPDATE SET active_user_id=excluded.active_user_id`).run(root,target)
  profileSelectionEpoch++
}
export function accountBinding(userId: string) {
  return db.prepare('SELECT * FROM github_sync_accounts WHERE local_user_id=?').get(userId) as
    { root_user_id: string; account_id: string; local_user_id: string; login: string } | undefined
}
export function selectedProfile(userId: string) {
  const root = profileRoot(userId)
  return (db.prepare('SELECT active_user_id FROM github_sync_profile_selection WHERE root_user_id=?').get(root) as {active_user_id:string} | undefined)?.active_user_id || root
}
export function prepareAccountProfile(origin: string, identity: GitHubIdentity) {
  const binding = accountBinding(origin), root = profileRoot(origin)
  if (selectedProfile(origin) !== origin) return fail('PROFILE_CHANGED', 'A conta mudou em outra janela. Reabra o aplicativo.')
  return db.transaction(() => {
    const existing = db.prepare('SELECT local_user_id FROM github_sync_accounts WHERE root_user_id=? AND account_id=?').get(root,identity.accountId) as {local_user_id:string} | undefined
    if (existing) {
      db.prepare('UPDATE github_sync_accounts SET login=? WHERE local_user_id=?').run(identity.username,existing.local_user_id)
      return existing.local_user_id
    }
    let target = origin
    if (binding) {
      target = randomUUID()
      let name = `${identity.username} (GitHub)`, suffix = 1
      while (db.prepare('SELECT 1 FROM users WHERE username=?').get(name)) name = `${identity.username} (GitHub ${++suffix})`
      db.prepare('INSERT INTO users(id,username,password_hash,created_at) VALUES(?,?,?,?)').run(target,name,'!personal-local!',new Date().toISOString())
      db.prepare('INSERT OR IGNORE INTO curriculum_initialization(user_id) VALUES(?)').run(target)
    } else {
      // An upgraded connected library already has an owner hint. Never adopt it
      // into a different GitHub account during the first identity migration.
      const old = db.prepare('SELECT repository FROM github_sync_config WHERE user_id=?').get(origin) as {repository:string|null} | undefined
      if (old?.repository && old.repository.split('/')[0].toLowerCase() !== identity.username.toLowerCase()) return fail('ACCOUNT_MISMATCH', 'Autorize primeiro a conta proprietária da biblioteca existente.')
    }
    db.prepare('INSERT INTO github_sync_accounts(root_user_id,account_id,local_user_id,login) VALUES(?,?,?,?)').run(root,identity.accountId,target,identity.username)
    db.prepare('INSERT OR IGNORE INTO github_sync_profiles(local_user_id,root_user_id) VALUES(?,?)').run(target,root)
    return target
  })()
}
export function activateAccountProfile(origin: string, target: string, accountId: string) {
  const binding = accountBinding(target)
  if (!binding || binding.account_id !== accountId || selectedProfile(origin) !== origin) return fail('ACCOUNT_MISMATCH', 'A conta autorizada não corresponde à biblioteca local.')
  db.transaction(() => {
    db.prepare('INSERT INTO github_sync_profile_selection(root_user_id,active_user_id) VALUES(?,?) ON CONFLICT(root_user_id) DO UPDATE SET active_user_id=excluded.active_user_id').run(binding.root_user_id,target)
    db.prepare('UPDATE github_sync_config SET github_account_id=? WHERE user_id=?').run(accountId,target)
  })()
  profileSelectionEpoch++
}
