import assert from 'node:assert/strict'
import test from 'node:test'
import { parseVideoProgress } from './modules/plugin-runtime/video-progress.js'

test('yt-dlp progress handles exact/estimated totals, missing fields and processing', () => {
  const progress = parseVideoProgress('cathub-progress:{"downloaded_bytes":50,"total_bytes":100,"speed":25,"eta":2}')
  assert.deepEqual(progress, { stage: 'downloading', downloadedBytes: 50, totalBytes: 100, speedBytesPerSecond: 25, etaSeconds: 2 })
  assert.equal(parseVideoProgress('cathub-progress:{"total_bytes_estimate":120}')?.totalBytes, 120)
  assert.equal(parseVideoProgress('cathub-progress:{"status":"processing"}')?.stage, 'processing')
  assert.equal(parseVideoProgress('cathub-progress:{"total_bytes":0,"speed":"NA"}')?.speedBytesPerSecond, null)
  assert.equal(parseVideoProgress('cathub-progress:{"total_bytes":-1}')?.totalBytes, null)
  assert.equal(parseVideoProgress('ERROR: extractor failed'), null)
  assert.equal(parseVideoProgress('cathub-progress:invalid'), null)
})
