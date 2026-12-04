import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { gzipSync } from 'node:zlib'
import { AppError } from './http/errors.js'
import {
  gunzipWithLimit,
  readResponseBytesWithLimit,
  readResponseTextWithLimit
} from './http/stream-limits.js'
import { executeSafeProxy } from './modules/plugin-runtime/service.js'
import { encryptWithPassphrase } from './modules/sync/crypto.js'
import { decryptVaultPayload } from './modules/drive-vault/vault.js'

describe('Streaming read limits & gzip bomb protection', () => {
  it('cancels ReadableStream mid-flight when response exceeds maxBytes without reading the rest', async () => {
    let pulled = 0
    let cancelled = false
    const chunk = new Uint8Array(1024).fill(65) // 1 KB

    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled++
        if (pulled > 100) {
          controller.close()
          return
        }
        controller.enqueue(chunk)
      },
      cancel() {
        cancelled = true
      }
    })

    const res = new Response(stream, { status: 200 })
    await assert.rejects(
      () => readResponseBytesWithLimit(res, 4096, 'Excedeu 4 KB'),
      (err: unknown) => err instanceof AppError && err.status === 413 && err.message === 'Excedeu 4 KB'
    )
    assert.equal(cancelled, true, 'Underlying stream must be cancelled on overflow')
    assert.ok(pulled <= 6, `Expected stream to stop early, pulled ${pulled} chunks`)
  })

  it('fast-fails on oversized Content-Length before pulling chunks', async () => {
    let pulled = 0
    let cancelled = false
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled++
        controller.enqueue(new Uint8Array(16))
      },
      cancel() {
        cancelled = true
      }
    })
    const res = new Response(stream, {
      status: 200,
      headers: { 'content-length': String(10 * 1024 * 1024) }
    })
    await assert.rejects(
      () => readResponseTextWithLimit(res, 1024, 'Muito grande'),
      (err: unknown) => err instanceof AppError && err.status === 413
    )
    assert.equal(pulled, 0)
    assert.equal(cancelled, true)
  })

  it('plugin proxy cancels oversized streaming responses (> 3 MB) during read', async () => {
    let pulled = 0
    let cancelled = false
    const halfMb = new Uint8Array(512 * 1024).fill(97)
    const fakeFetch: typeof fetch = async () => {
      const stream = new ReadableStream<Uint8Array>({
        pull(controller) {
          pulled++
          if (pulled > 30) {
            controller.close()
            return
          }
          controller.enqueue(halfMb)
        },
        cancel() {
          cancelled = true
        }
      })
      return new Response(stream, { status: 200, headers: { 'content-type': 'text/plain' } })
    }

    await assert.rejects(
      () =>
        executeSafeProxy(
          { url: 'https://example.com/huge', method: 'GET' },
          { resolveDns: false, fetchFn: fakeFetch }
        ),
      (err: unknown) => err instanceof AppError && err.status === 413
    )
    assert.equal(cancelled, true)
    assert.ok(pulled <= 8, `Expected proxy to stop near 3 MB (~7 chunks), pulled ${pulled}`)
  })

  it('rejects gzip bombs in gunzipWithLimit and decryptVaultPayload with 413', () => {
    // 2 MB of zeros compresses to ~2 KB gzip — classic decompression bomb pattern
    const bombPlain = Buffer.alloc(2 * 1024 * 1024, '0')
    const bombGzip = gzipSync(bombPlain)
    assert.ok(bombGzip.byteLength < 10_000, 'Compressed payload should be tiny')

    assert.throws(
      () => gunzipWithLimit(bombGzip, 64 * 1024, 'Bomba gzip bloqueada'),
      (err: unknown) => err instanceof AppError && err.status === 413
    )

    const passphrase = 'vault-passphrase-test'
    const encrypted = encryptWithPassphrase(bombGzip.toString('base64'), passphrase)
    const vaultJson = JSON.stringify({
      format: 'cathub-encrypted-vault',
      version: 1,
      createdAt: new Date().toISOString(),
      cipher: 'aes-256-gcm',
      kdf: 'scrypt',
      compression: 'gzip',
      payload: encrypted
    })

    assert.throws(
      () => decryptVaultPayload(vaultJson, passphrase, 64 * 1024),
      (err: unknown) => err instanceof AppError && err.status === 413
    )
  })
})
