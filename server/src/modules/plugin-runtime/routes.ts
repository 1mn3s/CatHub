import { Hono } from 'hono'
import type { AppEnv } from '../../http/types.js'
import { getPlugin } from '../plugins/service.js'
import * as service from './service.js'
import * as video from './video.js'
import * as chess from './chess.js'
import { videoDownloads } from './video-downloads.js'

export function pluginRuntimeRoutes() {
  const routes = new Hono<AppEnv>()

  routes.get('/plugin-runtime/capabilities', async (c) => {
    return c.json(await service.getRuntimeCapabilities())
  })

  routes.get('/plugin-runtime/video/capabilities', async (c) => {
    video.requireCatVideoEnabled(c.get('userId'))
    return c.json(await video.probeVideoCapabilities())
  })

  routes.get('/plugin-runtime/video/library', (c) => {
    video.requireCatVideoEnabled(c.get('userId'))
    return c.json({ videos: video.listVideos(c.get('userId')) })
  })

  routes.get('/plugin-runtime/video/downloads', (c) => {
    const uid = c.get('userId')
    video.requireCatVideoEnabled(uid)
    c.header('Cache-Control', 'no-store')
    return c.json({ downloads: videoDownloads.list(uid) })
  })

  routes.post('/plugin-runtime/video/downloads', async (c) => {
    const uid = c.get('userId')
    video.requireCatVideoEnabled(uid)
    const body = await c.req.json().catch(() => null)
    c.header('Cache-Control', 'no-store')
    return c.json({ download: videoDownloads.start(uid, body) }, 202)
  })

  routes.get('/plugin-runtime/video/downloads/:id', (c) => {
    const uid = c.get('userId')
    video.requireCatVideoEnabled(uid)
    c.header('Cache-Control', 'no-store')
    return c.json({ download: videoDownloads.get(uid, c.req.param('id')) })
  })

  routes.delete('/plugin-runtime/video/downloads/:id', (c) => {
    const uid = c.get('userId')
    video.requireCatVideoEnabled(uid)
    c.header('Cache-Control', 'no-store')
    return c.json({ download: videoDownloads.cancel(uid, c.req.param('id')) })
  })

  routes.post('/plugin-runtime/video/download', async (c) => {
    const uid = c.get('userId')
    video.requireCatVideoEnabled(uid)
    const body = await c.req.json().catch(() => null)
    const item = await videoDownloads.runSync(uid, body, c.req.raw.signal)
    return c.json({ video: item }, 201)
  })

  routes.post('/plugin-runtime/video/resolve', async (c) => {
    const uid = c.get('userId')
    video.requireCatVideoEnabled(uid)
    const body = await c.req.json().catch(() => null)
    return c.json(await video.resolvePlaylistUrls(body, { signal: c.req.raw.signal }))
  })

  routes.post('/plugin-runtime/video/register', async (c) => {
    const uid = c.get('userId')
    video.requireCatVideoEnabled(uid)
    const body = await c.req.json().catch(() => null)
    const item = await video.registerUploadedVideo(uid, body)
    return c.json({ video: item }, 201)
  })

  routes.delete('/plugin-runtime/video/:id', async (c) => {
    const uid = c.get('userId')
    video.requireCatVideoEnabled(uid)
    return c.json(await video.deleteVideo(uid, c.req.param('id')))
  })

  routes.post('/plugin-runtime/proxy', async (c) => {
    const body = await c.req.json().catch(() => null)
    const apiPlugin = getPlugin(c.get('userId'), 'catapi')
    const allowLocalhost = apiPlugin.config.allowLocalhost !== false
    return c.json(await service.executeSafeProxy(body, { allowLocalhost }))
  })

  routes.post('/plugin-runtime/network/dns', async (c) => {
    const body = await c.req.json().catch(() => null)
    return c.json(await service.runDnsLookup(body))
  })

  routes.post('/plugin-runtime/network/tcp', async (c) => {
    const body = await c.req.json().catch(() => null)
    return c.json(await service.runTcpCheck(body))
  })

  routes.get('/plugin-runtime/network/interfaces', (c) => {
    return c.json({ interfaces: service.listLocalNetworkInterfaces() })
  })

  routes.get('/plugin-runtime/terminal/allowed', (c) => {
    return c.json({ commands: service.getAllowedLocalTerminalCommands() })
  })

  routes.post('/plugin-runtime/terminal/exec', async (c) => {
    const body = await c.req.json().catch(() => null)
    return c.json(await service.runRestrictedLocalTerminalCommand(c.get('userId'), body))
  })

  routes.get('/plugin-runtime/chess/ai-providers', async (c) => {
    return c.json(await chess.getChessAiProviders(c.get('userId')))
  })

  routes.post('/plugin-runtime/chess/analyze', async (c) => {
    const body = await c.req.json().catch(() => null)
    return c.json(await chess.analyzeChessPosition(c.get('userId'), body))
  })

  routes.post('/plugin-runtime/chess/play-move', async (c) => {
    const body = await c.req.json().catch(() => null)
    return c.json(await chess.chooseChessMoveWithAi(c.get('userId'), body))
  })

  return routes
}
