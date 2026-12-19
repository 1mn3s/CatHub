import { offlineVault } from '../../persistence/vault-crypto.js'
import { Hono } from 'hono'
import type { AppEnv } from '../../http/types.js'
import { AppError } from '../../http/errors.js'
import { exportBackupWithJson, importBackup } from './service.js'
import {
  deleteCloudBackupConfig,
  deleteCloudBackupVersion,
  getCloudBackupStatus,
  listCloudBackupVersions,
  pushCloudBackup,
  restoreCloudBackup,
  saveCloudBackupConfig,
  testCloudBackupConnection
} from './cloud-storage.js'
import {
  detectCloudFolders,
  ensureMirrorSchedule,
  getMachineSyncInfo,
  getMirrorConfig,
  listMirrorVersions,
  restoreMirrorVersion,
  runMirror,
  updateMirrorConfig,
  getMirrorSafety,
  verifyMirrorVersion
} from './mirror.js'

export function backupRoutes() {
  const routes = new Hono<AppEnv>()
  routes.get('/backup/mirror', (c) => {
    const uid = c.get('userId')
    ensureMirrorSchedule(uid)
    return c.json({
      config: getMirrorConfig(uid),
      suggestions: detectCloudFolders(),
      machine: getMachineSyncInfo(),
      versions: listMirrorVersions(uid),
      safety: getMirrorSafety(uid)
    })
  })
  routes.put('/backup/mirror', async (c) => {
    const uid = c.get('userId')
    const config = await updateMirrorConfig(uid, await c.req.json().catch(() => null))
    return c.json({
      config,
      versions: listMirrorVersions(uid),
      safety: getMirrorSafety(uid)
    })
  })
  routes.post('/backup/mirror/run', async (c) => {
    const uid = c.get('userId')
    const result = await runMirror(uid)
    return c.json({
      ...result,
      versions: listMirrorVersions(uid),
      safety: getMirrorSafety(uid)
    })
  })
  routes.get('/backup/mirror/versions', (c) =>
    c.json({ versions: listMirrorVersions(c.get('userId')) })
  )
  routes.post('/backup/mirror/restore', async (c) => {
    const body = (await c.req.json().catch(() => null)) as { filename?: unknown; password?: string; recovery?: boolean } | null
    return c.json(await restoreMirrorVersion(c.get('userId'), body?.filename, body?.password, body?.recovery))
  })
  routes.post('/backup/mirror/verify', async c => {
    const body = await c.req.json().catch(() => null)
    return c.json(await verifyMirrorVersion(c.get('userId'), body?.filename, body?.password, body?.recovery))
  })
  routes.get('/backup/cloud', (c) => c.json(getCloudBackupStatus(c.get('userId'))))
  routes.put('/backup/cloud/:provider', async (c) => {
    const body = (await c.req.json().catch(() => null)) || {}
    return c.json({
      provider: saveCloudBackupConfig(c.get('userId'), c.req.param('provider'), body)
    })
  })
  routes.delete('/backup/cloud/:provider', (c) =>
    c.json({
      provider: deleteCloudBackupConfig(c.get('userId'), c.req.param('provider'))
    })
  )
  routes.post('/backup/cloud/:provider/test', async (c) => {
    const body = (await c.req.json().catch(() => null)) || {}
    return c.json(await testCloudBackupConnection(c.get('userId'), c.req.param('provider'), body))
  })
  routes.get('/backup/cloud/:provider/versions', async (c) =>
    c.json(await listCloudBackupVersions(c.get('userId'), c.req.param('provider')))
  )
  routes.post('/backup/cloud/:provider/push', async (c) =>
    c.json(await pushCloudBackup(c.get('userId'), c.req.param('provider')))
  )
  routes.post('/backup/cloud/:provider/restore', async (c) => {
    const body = (await c.req.json().catch(() => null)) as {
      path?: unknown
      password?: string
      recovery?: boolean
    } | null
    return c.json(
      await restoreCloudBackup(c.get('userId'), c.req.param('provider'), {
        path: body?.path,
        password: body?.password,
        recovery: body?.recovery
      })
    )
  })
  routes.delete('/backup/cloud/:provider/versions', async (c) => {
    const body = (await c.req.json().catch(() => null)) as { path?: unknown } | null
    return c.json(await deleteCloudBackupVersion(c.get('userId'), c.req.param('provider'), body?.path))
  })
  routes.get('/backup', (c) => {
    const { payload } = exportBackupWithJson(c.get('userId'))
    const json = JSON.stringify(offlineVault.exportValue(payload))
    if (Buffer.byteLength(json) > 60 * 1024 * 1024) throw new AppError('Backup excede 60 MB.', 413)
    c.header('Content-Type', 'application/json; charset=utf-8')
    c.header(
      'Content-Disposition',
      `attachment; filename="lm-study-hub-backup-${new Date().toISOString().slice(0, 10)}.json"`
    )
    return c.body(json)
  })
  routes.post('/backup/import', async (c) => {
    if (Number(c.req.header('content-length') || 0) > 60 * 1024 * 1024)
      throw new AppError('Backup excede 60 MB', 413)
    const text = await c.req.text()
    if (Buffer.byteLength(text) > 60 * 1024 * 1024) throw new AppError('Backup excede 60 MB', 413)
    let input: unknown
    try {
      input = JSON.parse(text)
    } catch {
      throw new AppError('JSON inválido', 400)
    }
    const wrapped = input as { encryptedBackup?: unknown; password?: string; recovery?: boolean } | null
    let decoded: unknown
    try {
      decoded = wrapped?.encryptedBackup
        ? offlineVault.importValue(wrapped.encryptedBackup, wrapped.password, wrapped.recovery)
        : offlineVault.importValue(input)
    } catch (error) {
      if (wrapped?.encryptedBackup && wrapped.recovery === undefined && wrapped.password && /^[a-f0-9]{64}$/i.test(wrapped.password))
        decoded = offlineVault.importValue(wrapped.encryptedBackup, wrapped.password, true)
      else throw error
    }
    if (decoded && typeof decoded === 'object' && 'text' in decoded && typeof decoded.text === 'string') decoded = JSON.parse(decoded.text)
    return c.json(importBackup(c.get('userId'), decoded))
  })
  return routes
}
