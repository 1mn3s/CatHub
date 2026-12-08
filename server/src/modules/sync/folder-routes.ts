import { Hono, type Context } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { dirname } from 'node:path'
import { config } from '../../config.js'
import { AppError } from '../../http/errors.js'
import type { AppEnv } from '../../http/types.js'
import { detectCloudFolders } from '../backup/mirror.js'
import {
  compactFolderSync,
  configureFolderSync,
  disconnectFolderSync,
  getFolderSyncStatus,
  inspectFolder,
  listFolderSyncConflicts,
  resolveFolderSyncConflict,
  syncFolder
} from './folder-sync.js'

const execute = promisify(execFile)
let choosing = false
async function chooseFolder() {
  if (choosing) throw new AppError('A janela de seleção de pasta já está aberta.', 409)
  choosing = true
  try {
    let result: { stdout: string }
    if (process.platform === 'win32')
      result = await execute(
        'powershell.exe',
        [
          '-NoProfile',
          '-STA',
          '-Command',
          '[Console]::OutputEncoding=New-Object Text.UTF8Encoding($false); Add-Type -AssemblyName System.Windows.Forms; $d=New-Object System.Windows.Forms.FolderBrowserDialog; $d.Description="Escolha a pasta do Drive, OneDrive ou Syncthing para as notas do CatHub"; if($d.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK){[Console]::Out.Write($d.SelectedPath)}; $d.Dispose()'
        ],
        { windowsHide: true, timeout: 120000, encoding: 'utf8' }
      )
    else if (process.platform === 'darwin')
      result = await execute(
        'osascript',
        [
          '-e',
          'POSIX path of (choose folder with prompt "Escolha a pasta do Drive, OneDrive ou Syncthing para o CatHub")'
        ],
        { timeout: 120000, encoding: 'utf8' }
      )
    else
      result = await execute(
        'zenity',
        ['--file-selection', '--directory', '--title=Escolha a pasta de notas do CatHub'],
        { timeout: 120000, encoding: 'utf8' }
      )
    return { path: result.stdout.trim() }
  } catch (error) {
    if ((error as { code?: number }).code === 1) return { path: '' }
    throw new AppError(
      'Não foi possível abrir o seletor. Cole o caminho da pasta no campo abaixo.',
      409
    )
  } finally {
    choosing = false
  }
}
export function folderSyncRoutes() {
  const routes = new Hono<AppEnv>()
  async function input(c: Context<AppEnv>) {
    const value: unknown = await c.req.json().catch(() => null)
    if (!value || typeof value !== 'object' || Array.isArray(value))
      throw new AppError('Envie uma configuração válida.', 400)
    return value as Record<string, unknown>
  }
  routes.use('/folder-sync/*', async (c, next) => {
    if (!config.personalLocal)
      throw new AppError('Configure a pasta no aplicativo deste computador.', 403)
    await next()
  })
  routes.use('/folder-sync/*', bodyLimit({ maxSize: 16000 }))
  routes.get('/folder-sync/status', async (c) => {
    const detailed = c.req.query('detailed') === '1'
    const status = await getFolderSyncStatus(c.get('userId'), { detailed })
    return c.json({
      ...status,
      suggestions:
        !status.connected || detailed
          ? detectCloudFolders()
              .filter((s) => s.provider !== 'local')
              .map((s) => ({ ...s, path: dirname(s.path) }))
          : []
    })
  })
  routes.post('/folder-sync/pick', async (c) => c.json(await chooseFolder()))
  routes.post('/folder-sync/inspect', async (c) => c.json(inspectFolder(await input(c))))
  routes.put('/folder-sync/config', async (c) =>
    c.json(await configureFolderSync(c.get('userId'), await input(c)))
  )
  routes.post('/folder-sync/disconnect', async (c) =>
    c.json(await disconnectFolderSync(c.get('userId')))
  )
  routes.post('/folder-sync/now', async (c) =>
    c.json(await syncFolder(c.get('userId'), await input(c)))
  )
  routes.post('/folder-sync/compact', async (c) =>
    c.json(await compactFolderSync(c.get('userId'), await input(c)))
  )
  routes.get('/folder-sync/conflicts', (c) => c.json(listFolderSyncConflicts(c.get('userId'))))
  routes.post('/folder-sync/conflicts/:revisionId/resolve', async (c) =>
    c.json(await resolveFolderSyncConflict(c.get('userId'), c.req.param('revisionId'), await input(c)))
  )
  return routes
}
