import { Hono } from 'hono'
import { createReadStream } from 'node:fs'
import { Readable } from 'node:stream'
import type { AppEnv } from '../../http/types.js'
import { AppError } from '../../http/errors.js'
import { getPlugin } from '../plugins/service.js'
import * as service from './service.js'
import * as video from './video.js'
import * as chess from './chess.js'
import * as audio from './audio.js'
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

  // ==================== CatAudio Runtime ====================

  routes.get('/plugin-runtime/audio/capabilities', async (c) => {
    const uid = c.get('userId')
    audio.requireCatAudioEnabled(uid)
    return c.json(await audio.probeAudioCapabilities(uid))
  })

  routes.get('/plugin-runtime/audio/native/status', (c) => {
    const uid = c.get('userId')
    audio.requireCatAudioEnabled(uid)
    return c.json(audio.getActiveNativeStatus(uid))
  })

  routes.get('/plugin-runtime/audio/recordings', (c) => {
    const uid = c.get('userId')
    audio.requireCatAudioEnabled(uid)
    return c.json({
      recordings: audio.listRecordings(uid),
      disk: audio.getDiskSpaceInfo(),
      activeJobs: audio.listActiveTranscriptionJobs(uid)
    })
  })

  routes.post('/plugin-runtime/audio/recordings/start', async (c) => {
    const uid = c.get('userId')
    audio.requireCatAudioEnabled(uid)
    const body = await c.req.json().catch(() => null)
    const recording = await audio.startRecordingSession(uid, body)
    return c.json({ recording }, 201)
  })

  routes.post('/plugin-runtime/audio/recordings/:id/chunk', async (c) => {
    const uid = c.get('userId')
    audio.requireCatAudioEnabled(uid)
    const elapsedRaw = c.req.header('x-elapsed-sec') || c.req.query('elapsedSec')
    const elapsedSec = elapsedRaw !== undefined ? Number(elapsedRaw) : undefined
    const buf = Buffer.from(await c.req.arrayBuffer())
    return c.json(audio.appendRecordingChunk(uid, c.req.param('id'), buf, elapsedSec))
  })

  routes.post('/plugin-runtime/audio/recordings/:id/pause', async (c) => {
    const uid = c.get('userId')
    audio.requireCatAudioEnabled(uid)
    const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null
    const elapsedSec = typeof body?.elapsedSec === 'number' ? body.elapsedSec : undefined
    return c.json({ recording: await audio.pauseRecordingSession(uid, c.req.param('id'), elapsedSec) })
  })

  routes.post('/plugin-runtime/audio/recordings/:id/resume', async (c) => {
    const uid = c.get('userId')
    audio.requireCatAudioEnabled(uid)
    return c.json({ recording: await audio.resumeRecordingSession(uid, c.req.param('id')) })
  })

  routes.post('/plugin-runtime/audio/recordings/:id/finalize', async (c) => {
    const uid = c.get('userId')
    audio.requireCatAudioEnabled(uid)
    const body = await c.req.json().catch(() => null)
    return c.json({ recording: await audio.finalizeRecordingSession(uid, c.req.param('id'), body) })
  })

  routes.post('/plugin-runtime/audio/recordings/:id/recover', async (c) => {
    const uid = c.get('userId')
    audio.requireCatAudioEnabled(uid)
    return c.json({ recording: await audio.recoverInterruptedRecording(uid, c.req.param('id')) })
  })

  routes.post('/plugin-runtime/audio/recordings/import', async (c) => {
    const uid = c.get('userId')
    audio.requireCatAudioEnabled(uid)
    const contentType = c.req.header('content-type') || ''
    if (!contentType.includes('multipart/form-data')) {
      throw new AppError('Use multipart/form-data para importar arquivos de áudio', 400)
    }
    const form = await c.req.formData()
    const file = form.get('file')
    if (!(file instanceof File)) {
      throw new AppError('Arquivo de áudio obrigatório no campo "file"', 400)
    }
    const title = typeof form.get('title') === 'string' ? String(form.get('title')) : undefined
    const recording = await audio.importExternalAudioFile(uid, {
      fileName: file.name,
      mimeType: file.type,
      title,
      file
    })
    return c.json({ recording }, 201)
  })

  routes.patch('/plugin-runtime/audio/recordings/:id', async (c) => {
    const uid = c.get('userId')
    audio.requireCatAudioEnabled(uid)
    const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null
    return c.json({ recording: audio.renameRecording(uid, c.req.param('id'), body?.title) })
  })

  routes.delete('/plugin-runtime/audio/recordings/:id', async (c) => {
    const uid = c.get('userId')
    audio.requireCatAudioEnabled(uid)
    return c.json(await audio.deleteRecording(uid, c.req.param('id')))
  })

  routes.get('/plugin-runtime/audio/recordings/:id/stream', (c) => {
    const uid = c.get('userId')
    audio.requireCatAudioEnabled(uid)
    const info = audio.getRecordingStreamInfo(uid, c.req.param('id'))
    const total = info.sizeBytes
    const rangeHeader = c.req.header('range')

    if (rangeHeader && total > 0) {
      const match = rangeHeader.match(/^bytes=(\d*)-(\d*)$/)
      if (!match) {
        return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${total}` } })
      }
      const start = match[1] ? Number.parseInt(match[1], 10) : Math.max(0, total - Number.parseInt(match[2] || '0', 10))
      const end = match[2] ? Math.min(total - 1, Number.parseInt(match[2], 10)) : total - 1
      if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start > end || start >= total) {
        return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${total}` } })
      }
      const chunkLen = end - start + 1
      const stream = Readable.toWeb(createReadStream(info.filePath, { start, end })) as ReadableStream
      return new Response(stream, {
        status: 206,
        headers: {
          'Content-Type': info.mimeType,
          'Content-Length': String(chunkLen),
          'Content-Range': `bytes ${start}-${end}/${total}`,
          'Accept-Ranges': 'bytes',
          'Cache-Control': 'no-store'
        }
      })
    }

    const stream = Readable.toWeb(createReadStream(info.filePath)) as ReadableStream
    return new Response(stream, {
      status: 200,
      headers: {
        'Content-Type': info.mimeType,
        'Content-Length': String(total),
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'no-store'
      }
    })
  })

  routes.get('/plugin-runtime/audio/recordings/:id/download', (c) => {
    const uid = c.get('userId')
    audio.requireCatAudioEnabled(uid)
    const info = audio.getRecordingStreamInfo(uid, c.req.param('id'))
    const stream = Readable.toWeb(createReadStream(info.filePath)) as ReadableStream
    return new Response(stream, {
      status: 200,
      headers: {
        'Content-Type': info.mimeType,
        'Content-Length': String(info.sizeBytes),
        'Content-Disposition': `attachment; filename="${info.downloadFileName}"`,
        'Cache-Control': 'no-store'
      }
    })
  })

  routes.get('/plugin-runtime/audio/recordings/:id/markers', (c) => {
    const uid = c.get('userId')
    audio.requireCatAudioEnabled(uid)
    return c.json({ markers: audio.listMarkers(uid, c.req.param('id')) })
  })

  routes.post('/plugin-runtime/audio/recordings/:id/markers', async (c) => {
    const uid = c.get('userId')
    audio.requireCatAudioEnabled(uid)
    const body = await c.req.json().catch(() => null)
    return c.json({ marker: audio.addMarker(uid, c.req.param('id'), body) }, 201)
  })

  routes.delete('/plugin-runtime/audio/recordings/:id/markers/:markerId', (c) => {
    const uid = c.get('userId')
    audio.requireCatAudioEnabled(uid)
    return c.json(audio.deleteMarker(uid, c.req.param('id'), c.req.param('markerId')))
  })

  routes.get('/plugin-runtime/audio/models', (c) => {
    const uid = c.get('userId')
    audio.requireCatAudioEnabled(uid)
    return c.json(audio.listWhisperModels(uid))
  })

  routes.post('/plugin-runtime/audio/models/:id/download', async (c) => {
    const uid = c.get('userId')
    audio.requireCatAudioEnabled(uid)
    return c.json({ transfer: await audio.downloadWhisperModel(uid, c.req.param('id')) }, 202)
  })

  routes.post('/plugin-runtime/audio/models/:id/pause', (c) => {
    const uid = c.get('userId')
    audio.requireCatAudioEnabled(uid)
    return c.json({ transfer: audio.pauseWhisperModelDownload(uid, c.req.param('id')) })
  })

  routes.post('/plugin-runtime/audio/models/:id/cancel', (c) => {
    const uid = c.get('userId')
    audio.requireCatAudioEnabled(uid)
    return c.json({ transfer: audio.cancelWhisperModelDownload(uid, c.req.param('id')) })
  })

  routes.post('/plugin-runtime/audio/models/:id/verify', async (c) => {
    const uid = c.get('userId')
    audio.requireCatAudioEnabled(uid)
    return c.json(await audio.verifyWhisperModel(uid, c.req.param('id')))
  })

  routes.post('/plugin-runtime/audio/models/import', async (c) => {
    const uid = c.get('userId')
    audio.requireCatAudioEnabled(uid)
    const contentType = c.req.header('content-type') || ''
    if (!contentType.includes('multipart/form-data')) {
      throw new AppError('Use multipart/form-data para importar um modelo Whisper (.bin)', 400)
    }
    const form = await c.req.formData()
    const file = form.get('file')
    if (!(file instanceof File)) {
      throw new AppError('Arquivo de modelo obrigatório no campo "file"', 400)
    }
    const name = typeof form.get('name') === 'string' ? String(form.get('name')) : undefined
    const resource = await audio.importWhisperModelFile(uid, file, name)
    return c.json({ resource }, 201)
  })

  routes.delete('/plugin-runtime/audio/models/:id', (c) => {
    const uid = c.get('userId')
    audio.requireCatAudioEnabled(uid)
    return c.json(audio.deleteWhisperModel(uid, c.req.param('id')))
  })

  routes.get('/plugin-runtime/audio/recordings/:id/transcription', (c) => {
    const uid = c.get('userId')
    audio.requireCatAudioEnabled(uid)
    const id = c.req.param('id')
    return c.json({
      transcription: audio.getTranscription(uid, id),
      job: audio.getTranscriptionJobState(id),
      markers: audio.listMarkers(uid, id)
    })
  })

  routes.post('/plugin-runtime/audio/recordings/:id/transcribe', async (c) => {
    const uid = c.get('userId')
    audio.requireCatAudioEnabled(uid)
    const body = await c.req.json().catch(() => null)
    const job = await audio.startTranscriptionJob(uid, c.req.param('id'), body)
    return c.json({ job }, 202)
  })

  routes.delete('/plugin-runtime/audio/recordings/:id/transcribe', (c) => {
    const uid = c.get('userId')
    audio.requireCatAudioEnabled(uid)
    return c.json({ job: audio.cancelTranscription(uid, c.req.param('id')) })
  })

  routes.patch('/plugin-runtime/audio/recordings/:id/transcription', async (c) => {
    const uid = c.get('userId')
    audio.requireCatAudioEnabled(uid)
    const body = await c.req.json().catch(() => null)
    return c.json({ transcription: audio.updateTranscription(uid, c.req.param('id'), body) })
  })

  routes.get('/plugin-runtime/audio/recordings/:id/export', (c) => {
    const uid = c.get('userId')
    audio.requireCatAudioEnabled(uid)
    const formatRaw = (c.req.query('format') || 'md').toLowerCase()
    const format = (['md', 'txt', 'srt', 'vtt'].includes(formatRaw) ? formatRaw : 'md') as 'md' | 'txt' | 'srt' | 'vtt'
    const exported = audio.exportTranscriptionContent(uid, c.req.param('id'), format)
    return c.json(exported)
  })

  return routes
}
