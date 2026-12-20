import { randomUUID } from 'node:crypto'
import { db } from '../../persistence/connection.js'
import { fail } from './types.js'

export type AppConfiguration = { clientId: string; appSlug: string; revision: string; updatedAt: string }
export function readAppConfiguration(userId: string): AppConfiguration | undefined {
  return db.prepare('SELECT client_id AS clientId,app_slug AS appSlug,revision,updated_at AS updatedAt FROM github_sync_app_config WHERE user_id=?').get(userId) as AppConfiguration | undefined
}
export function validateAppConfiguration(input: Record<string, unknown>) {
  if (Object.keys(input).some(key => !['clientId','appSlug'].includes(key))) fail('INVALID_APP_CONFIG', 'Envie somente Client ID e App Slug. Não envie segredos.', 400)
  const clientId = typeof input.clientId === 'string' ? input.clientId.trim() : ''
  const appSlug = typeof input.appSlug === 'string' ? input.appSlug.trim() : ''
  // GitHub App Client IDs use Iv1. (legacy) or Iv23li (current), not App IDs,
  // OAuth App IDs, PATs, URLs or passwords. GitHub validates existence in OAuth.
  if (!/^(?:Iv1\.[A-Za-z0-9]{8,80}|Iv23li[A-Za-z0-9]{8,80})$/.test(clientId)) fail('INVALID_CLIENT_ID', 'Informe o Client ID da GitHub App (Iv1. ou Iv23li), não o App ID numérico ou um token.', 400)
  if (!/^[a-z0-9](?:[a-z0-9-]{0,98}[a-z0-9])?$/.test(appSlug)) fail('INVALID_APP_SLUG', 'Informe apenas o slug da App, em letras minúsculas, números e hífens, sem URL.', 400)
  return {clientId,appSlug}
}
export function storeAppConfiguration(userId: string, value: {clientId:string;appSlug:string}) {
  db.prepare(`INSERT INTO github_sync_app_config(user_id,client_id,app_slug,revision,updated_at) VALUES(?,?,?,?,?)
    ON CONFLICT(user_id) DO UPDATE SET client_id=excluded.client_id,app_slug=excluded.app_slug,revision=excluded.revision,updated_at=excluded.updated_at`)
    .run(userId,value.clientId,value.appSlug,randomUUID(),new Date().toISOString())
}
export function appSetup(userId: string) {
  const app = readAppConfiguration(userId)
  return {
    mode: 'byoa' as const, configured: Boolean(app), clientId: app?.clientId || '', appSlug: app?.appSlug || '', updatedAt: app?.updatedAt || null,
    createAppUrl: 'https://github.com/settings/apps/new', manageAppsUrl: 'https://github.com/settings/apps',
    createRepositoryUrl: 'https://github.com/new',
    installationUrl: app ? `https://github.com/apps/${app.appSlug}/installations/new` : null,
    requirements: {contents:'write',metadata:'read',webhooks:false,deviceFlow:true,expiringTokens:true,installation:'only-on-this-account',repositorySelection:'selected',privateRepository:true},
    steps: ['create-private-app','configure-app','install-app','authorize-device','select-private-repository','test-connection','activate-sync']
  }
}
