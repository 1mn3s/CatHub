import { Hono } from 'hono'
import type { AppEnv } from '../../http/types.js'
import * as service from './service.js'
import { createEncryptedVault, decryptAndRestoreVault } from './vault.js'

function requestOrigin(urlStr: string): string {
  try {
    return new URL(urlStr).origin
  } catch {
    return 'http://127.0.0.1:8787'
  }
}

export function driveVaultRoutes() {
  const routes = new Hono<AppEnv>()

  routes.get('/drive-vault/status', (c) =>
    c.json(service.getDriveVaultStatus(c.get('userId'), requestOrigin(c.req.url)))
  )

  routes.put('/drive-vault/config', async (c) =>
    c.json(
      service.saveDriveVaultConfig(
        c.get('userId'),
        await c.req.json().catch(() => null),
        requestOrigin(c.req.url)
      )
    )
  )

  routes.post('/drive-vault/oauth/start', (c) => {
    const apiOrigin = requestOrigin(c.req.url)
    const returnOrigin = c.req.header('origin') || apiOrigin
    return c.json(service.buildOAuthStartUrl(c.get('userId'), apiOrigin, returnOrigin))
  })

  routes.get('/drive-vault/oauth/callback', async (c) => {
    const oauthError = c.req.query('error')
    if (oauthError) {
      return c.html(
        `<!doctype html><html lang="pt-BR"><body style="font-family:system-ui;padding:32px;background:#141716;color:#edf1ee"><h2>Autorização cancelada</h2><p>Google retornou: ${oauthError.replace(/[<>&"]/g, '')}</p><p><a href="/#/drive-vault" style="color:#a4c8ad">Voltar ao CatHub</a></p></body></html>`,
        400
      )
    }
    const code = c.req.query('code') || ''
    const state = c.req.query('state') || ''
    const { returnUrl } = await service.handleOAuthCallback(code, state)
    return c.redirect(returnUrl, 302)
  })

  routes.post('/drive-vault/disconnect', (c) =>
    c.json(service.disconnectDrive(c.get('userId'), requestOrigin(c.req.url)))
  )

  routes.get('/drive-vault/files', async (c) =>
    c.json({ files: await service.listDriveVaultFiles(c.get('userId')) })
  )

  routes.post('/drive-vault/push', async (c) => {
    const body = (await c.req.json().catch(() => null)) as { passphrase?: unknown } | null
    return c.json(await service.pushEncryptedVaultToDrive(c.get('userId'), body?.passphrase), 201)
  })

  routes.post('/drive-vault/restore/:fileId', async (c) => {
    const body = (await c.req.json().catch(() => null)) as { passphrase?: unknown } | null
    return c.json(
      await service.restoreFromDriveFile(c.get('userId'), c.req.param('fileId'), body?.passphrase)
    )
  })

  routes.delete('/drive-vault/files/:fileId', async (c) =>
    c.json(await service.deleteDriveFile(c.get('userId'), c.req.param('fileId')))
  )

  // Portable Zero-Knowledge local encrypted vault (.cathub.enc) — works even without Google OAuth
  routes.post('/drive-vault/export-local', async (c) => {
    const body = (await c.req.json().catch(() => null)) as { passphrase?: unknown } | null
    const built = createEncryptedVault(c.get('userId'), body?.passphrase)
    c.header('Content-Type', 'application/octet-stream')
    c.header('Content-Disposition', `attachment; filename="${built.filename}"`)
    c.header('X-CatHub-Vault-Filename', built.filename)
    return c.body(built.vaultJson)
  })

  routes.post('/drive-vault/import-local', async (c) => {
    const body = (await c.req.json().catch(() => null)) as {
      vaultContent?: string
      passphrase?: unknown
    } | null
    return c.json(
      decryptAndRestoreVault(c.get('userId'), String(body?.vaultContent ?? ''), body?.passphrase)
    )
  })

  return routes
}
