import assert from 'node:assert/strict'
import test, { after } from 'node:test'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { normalizeDoc, plainText, toMarkdown } from './content.js'
import { SUITE_PLUGINS } from './modules/plugins/registry.js'
// Keep this integration fixture separate from the user's configured data directory.
const directory = mkdtempSync(join(tmpdir(), 'cathub-video-test-'))
process.env.DATA_DIR = directory
process.env.UPLOAD_DIR = join(directory, 'uploads')
process.env.CATSTUDY_LOCAL_OWNER_ID = ' '
process.env.CATSTUDY_MODE = 'PERSONAL_LOCAL'
const { downloadVideoFromUrl, listVideos, deleteVideo, probeVideoCapabilities } = await import('./modules/plugin-runtime/video.js')
const { createApp } = await import('./app.js')
const { db } = await import('./persistence/connection.js')
const { VideoDownloads } = await import('./modules/plugin-runtime/video-downloads.js')
const { initialVideoProgress } = await import('./modules/plugin-runtime/video-progress.js')
import type { VideoDownloadProgress } from './modules/plugin-runtime/video-progress.js'
import type { VideoRecord } from './modules/plugin-runtime/video.js'
after(() => {
  db.close()
  assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep + 'cathub-video-test-'))
  rmSync(directory, { recursive: true, force: true })
})

test('content.ts sanitizes video nodes, indexes text, and exports markdown', () => {
  const doc = normalizeDoc({
    type: 'doc',
    content: [
      {
        type: 'video',
        attrs: {
          src: '/api/workspace/assets/vid-123?inline=1',
          title: 'Entrevista de Pesquisa',
          sourceUrl: 'https://example.com/watch?v=abc',
          caption: 'Trecho principal aos 2:15',
          mimeType: 'video/mp4',
          width: 85
        }
      }
    ]
  })
  const node = doc.content?.[0]
  assert.equal(node?.type, 'video')
  assert.equal(node?.attrs?.src, '/api/workspace/assets/vid-123?inline=1')
  assert.equal(node?.attrs?.width, 85)
  assert.equal(node?.attrs?.sourceUrl, 'https://example.com/watch?v=abc')
  assert.match(plainText(doc), /Entrevista de Pesquisa/)
  assert.match(plainText(doc), /Trecho principal/)
  const md = toMarkdown(doc)
  assert.match(md, /\[Vídeo: Entrevista de Pesquisa\]\(\/api\/workspace\/assets\/vid-123\?inline=1\)/)
  assert.match(md, /https:\/\/example\.com\/watch\?v=abc/)

  // Rejects non-workspace video src and non-http sourceUrl
  const stripped = normalizeDoc({
    type: 'doc',
    content: [
      {
        type: 'video',
        attrs: {
          src: 'https://evil.example/video.mp4',
          sourceUrl: 'javascript:alert(1)',
          width: 999
        }
      }
    ]
  })
  assert.equal(stripped.content?.[0]?.attrs, undefined)
})

test('catvideo suite is registered in official plugins catalog', () => {
  const suite = SUITE_PLUGINS.find((p) => p.id === 'catvideo')
  assert.ok(suite, 'catvideo suite must exist')
  assert.ok(suite.modules && suite.modules.length === 1)
  assert.equal(suite.modules[0].id, 'catvideo')
})

test('video runtime routes require catvideo plugin to be installed and enabled', async () => {
  const app = createApp()
  const res = await app.request('/api/plugin-runtime/video/library')
  assert.equal(res.status, 403)
  assert.equal((await app.request('/api/plugin-runtime/video/downloads', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status, 403)
  assert.equal((await app.request('/api/plugin-runtime/video/downloads/unknown')).status, 403)
})

test('direct mp4 download saves to workspace assets and supports byte-range streaming', async () => {
  const fakeMp4 = new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32, 1, 2, 3, 4])
  const mockFetch: typeof fetch = async () =>
    new Response(fakeMp4, {
      status: 200,
      headers: {
        'content-type': 'video/mp4',
        'content-length': String(fakeMp4.byteLength)
      }
    })

  const userId = `test-video-${Date.now()}`
  const progress: VideoDownloadProgress[] = []
  const saved = await downloadVideoFromUrl(
    userId,
    { url: 'https://cdn.example.org/research-clip.mp4', title: 'Clip Teste' },
    { fetchFn: mockFetch, resolveDns: false, onProgress: (event) => progress.push(event) }
  )

  try {
    assert.equal(saved.title, 'Clip Teste')
    assert.equal(saved.mimeType, 'video/mp4')
    assert.equal(saved.size, fakeMp4.byteLength)
    assert.ok(progress.some((event) => event.stage === 'preparing'))
    assert.ok(progress.some((event) => event.stage === 'downloading' && event.downloadedBytes === fakeMp4.byteLength && event.totalBytes === fakeMp4.byteLength))
    assert.equal(progress.at(-1)?.stage, 'saving')
    assert.match(saved.src, /^\/api\/workspace\/assets\/.+\?inline=1$/)

    const listed = listVideos(userId)
    assert.ok(listed.some((v) => v.id === saved.id))
  } finally {
    await deleteVideo(userId, saved.id)
  }
})

test('download jobs return immediately, expose live progress, isolate users and complete', async () => {
  let finish!: (video: VideoRecord) => void
  const downloads = new VideoDownloads(async (_uid, _body, options) => {
    options.onProgress({ ...initialVideoProgress(), stage: 'downloading', downloadedBytes: 20 })
    return new Promise((resolve) => { finish = resolve })
  })
  const job = downloads.start('alice', { url: 'https://example.org/a.mp4' })
  assert.equal(job.state, 'running')
  assert.throws(() => downloads.start('alice', {}), /download em andamento/)
  assert.throws(() => downloads.get('bob', job.id), /não encontrado/)
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(downloads.get('alice', job.id).progress.downloadedBytes, 20)
  finish({ id: 'video-result' } as VideoRecord)
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(downloads.get('alice', job.id).state, 'completed')
  assert.equal(downloads.get('alice', job.id).video?.id, 'video-result')
})

test('download jobs report failures and release their concurrency slot', async () => {
  const downloads = new VideoDownloads(async () => { throw new Error('Origem indisponível') })
  const job = downloads.start('alice', {})
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(downloads.get('alice', job.id).state, 'failed')
  assert.equal(downloads.get('alice', job.id).error, 'Origem indisponível')
  assert.doesNotThrow(() => downloads.start('alice', {}))
  await new Promise((resolve) => setImmediate(resolve))
})

test('download jobs support active listing and cancellation with abort propagation', async () => {
  let aborted = false
  const downloads = new VideoDownloads(async (_user, _body, { signal }) => {
    return new Promise((_resolve, reject) => {
      signal?.addEventListener('abort', () => {
        aborted = true
        reject(new Error('Download cancelado.'))
      })
    })
  })
  const job = downloads.start('alice', { url: 'https://example.org/long.mp4' })
  assert.equal(downloads.list('alice').length, 1)
  assert.equal(downloads.list('bob').length, 0)
  await new Promise((resolve) => setImmediate(resolve))
  const cancelled = downloads.cancel('alice', job.id)
  assert.equal(cancelled.state, 'cancelled')
  assert.equal(aborted, true)
  // Slot is released immediately after cancellation
  assert.doesNotThrow(() => downloads.start('alice', { url: 'https://example.org/next.mp4' }))
  downloads.cancelAll()
})

test('orphan asset cleanup protects standalone CatVideo library entries', async () => {
  const { workspaceServiceFor } = await import('./modules/local-workspace/routes.js')
  const svc = workspaceServiceFor('orphan-video-user')
  const saved = await svc.saveAsset(new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112]), 'standalone.mp4')
  const { registerUploadedVideo } = await import('./modules/plugin-runtime/video.js')
  await registerUploadedVideo('orphan-video-user', { assetId: saved.id, title: 'Vídeo solto' })
  const report = svc.findOrphanAssets([])
  assert.equal(report.items.some((item) => item.id === saved.id), false)
  const deleted = await svc.deleteOrphanAssets([])
  assert.equal(deleted.deleted, 0)
  const info = await svc.assetInfo(saved.id)
  assert.equal(info.name, 'standalone.mp4')
})

test('real yt-dlp reports progress and parses missing metadata using a local video fixture', async (t) => {
  const capabilities = await probeVideoCapabilities()
  if (!capabilities.ytDlp.available || !capabilities.ffmpeg.available) {
    t.skip('Optional integration needs yt-dlp and FFmpeg installed')
    return
  }
  const fixture = join(directory, 'fixture.mp4')
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=blue:s=160x90:d=1', '-c:v', 'mpeg4', '-y', fixture], { windowsHide: true })
  const data = readFileSync(fixture)
  const origin = createServer((req, res) => {
    if (req.url === '/watch') {
      res.writeHead(200, { 'content-type': 'text/html' })
      res.end('<html><title>Local runtime fixture</title><video controls src="/clip.mp4"></video></html>')
    } else {
      res.writeHead(200, { 'content-type': 'video/mp4', 'content-length': data.length })
      res.end(data)
    }
  }).listen(0, '127.0.0.1')
  try {
    await once(origin, 'listening')
    const address = origin.address()
    assert.ok(address && typeof address === 'object')
    const progress: VideoDownloadProgress[] = []
    const item = await downloadVideoFromUrl('ytdlp-fixture', {
      url: `http://127.0.0.1:${address.port}/watch`
    }, { allowLocalhost: true, resolveDns: false, onProgress: (event) => progress.push(event) })
    assert.equal(item.size, data.length)
    assert.match(item.title, /Local runtime fixture/)
    assert.ok(progress.some((event) => event.stage === 'downloading' && event.downloadedBytes > 0))
    // This event only comes from the subprocess, so HTML fallback cannot conceal a regression.
    assert.ok(progress.some((event) => event.stage === 'processing'))
    assert.equal(progress.at(-1)?.stage, 'saving')
  } finally {
    await new Promise<void>((resolve) => origin.close(() => resolve()))
  }
})
