import { gunzipSync } from 'node:zlib'
import { AppError } from './errors.js'

/**
 * Reads a Fetch Response body while counting bytes incrementally.
 * Cancels the underlying stream immediately as soon as maxBytes is exceeded.
 */
export async function readResponseBytesWithLimit(
  response: Response,
  maxBytes: number,
  errorMessage = `Resposta excede o limite de ${Math.round(maxBytes / (1024 * 1024))} MB`
): Promise<Uint8Array> {
  const contentLengthHeader = response.headers.get('content-length')
  if (contentLengthHeader) {
    const declared = Number(contentLengthHeader)
    if (Number.isFinite(declared) && declared > maxBytes) {
      await response.body?.cancel().catch(() => {})
      throw new AppError(errorMessage, 413)
    }
  }

  if (!response.body) {
    const buf = new Uint8Array(await response.arrayBuffer())
    if (buf.byteLength > maxBytes) {
      throw new AppError(errorMessage, 413)
    }
    return buf
  }

  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value || value.byteLength === 0) continue
      total += value.byteLength
      if (total > maxBytes) {
        await reader.cancel('Response exceeded maximum byte limit').catch(() => {})
        throw new AppError(errorMessage, 413)
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }

  const out = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.byteLength
  }
  return out
}

export async function readResponseTextWithLimit(
  response: Response,
  maxBytes: number,
  errorMessage?: string
): Promise<string> {
  const bytes = await readResponseBytesWithLimit(response, maxBytes, errorMessage)
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes)
}

/**
 * Decompresses a gzip buffer with a strict upper bound on decompressed output size
 * to defend against decompression bombs (gzip bombs).
 */
export function gunzipWithLimit(
  compressed: Buffer,
  maxOutputBytes: number,
  errorMessage = 'Conteúdo descomprimido excede o limite seguro.'
): Buffer {
  try {
    return gunzipSync(compressed, { maxOutputLength: maxOutputBytes })
  } catch (err) {
    const code = (err as { code?: string } | null)?.code
    if (code === 'ERR_BUFFER_TOO_LARGE') {
      throw new AppError(errorMessage, 413)
    }
    throw err
  }
}
