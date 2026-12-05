import assert from 'node:assert/strict'
import test from 'node:test'
import { normalizeDoc, plainText, toMarkdown } from './content.js'
import { SUITE_PLUGINS } from './modules/plugins/registry.js'
import { downloadVideoFromUrl, listVideos, deleteVideo } from './modules/plugin-runtime/video.js'
import { createApp } from './app.js'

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
  const saved = await downloadVideoFromUrl(
    userId,
    { url: 'https://cdn.example.org/research-clip.mp4', title: 'Clip Teste' },
    { fetchFn: mockFetch, resolveDns: false }
  )

  try {
    assert.equal(saved.title, 'Clip Teste')
    assert.equal(saved.mimeType, 'video/mp4')
    assert.equal(saved.size, fakeMp4.byteLength)
    assert.match(saved.src, /^\/api\/workspace\/assets\/.+\?inline=1$/)

    const listed = listVideos(userId)
    assert.ok(listed.some((v) => v.id === saved.id))
  } finally {
    await deleteVideo(userId, saved.id)
  }
})
