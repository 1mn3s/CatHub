import { AppError } from '../../http/errors.js'
import { safeOutboundFetch, type OutboundPolicyOptions } from '../../http/outbound-policy.js'
import { APP_VERSION } from '../../version.js'

export const CLIP_MAX_BYTES = 2 * 1024 * 1024
export async function fetchClipPage(rawUrl: string, policy: OutboundPolicyOptions = {}) {
  if (!rawUrl || rawUrl.length > 4096) throw new AppError('Informe uma URL válida.', 400)
  const { response, finalUrl } = await safeOutboundFetch(rawUrl, {
    headers: { 'user-agent': `CatHubWebClipper/${APP_VERSION}`, accept: 'text/html,application/xhtml+xml,text/plain;q=0.9' },
    signal: AbortSignal.timeout(8000)
  }, { ...policy, allowLocalhost: false, allowPrivateNetwork: false, maxRedirects: 5 })
  if (!response.ok) {
    await response.body?.cancel()
    throw new AppError(`A página retornou HTTP ${response.status}. Cole o trecho manualmente.`, 502)
  }
  const contentType = (response.headers.get('content-type') || '').toLowerCase()
  if (!/text\/html|text\/plain|application\/xhtml\+xml/.test(contentType)) {
    await response.body?.cancel()
    throw new AppError('O endereço não retornou uma página HTML legível.', 400)
  }
  if (Number(response.headers.get('content-length')) > CLIP_MAX_BYTES) {
    await response.body?.cancel()
    throw new AppError('A página excede 2 MB. Cole o trecho manualmente.', 413)
  }
  const reader = response.body?.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  if (reader) try {
    for (;;) {
      const part = await reader.read()
      if (part.done) break
      size += part.value.byteLength
      if (size > CLIP_MAX_BYTES) {
        await reader.cancel()
        throw new AppError('A página excede 2 MB. Cole o trecho manualmente.', 413)
      }
      chunks.push(part.value)
    }
  } finally { reader.releaseLock() }
  return { url: finalUrl, contentType, text: Buffer.concat(chunks).toString('utf8') }
}
