import { sanitize, extractAttachmentRefs, type InlineImage } from './attachment-policy.js'
import { digest } from './storage.js'
import { fail, type Operation, type SyncConfig, type Policy } from './types.js'
import { normalizeDoc } from '../../content.js'
import { recordHash, validateOperation } from '../sync/folder-model.js'

export { checkLocalJson, checkWireBytes } from './json-budget.js'

export function validateProcessedOperation(op: Operation) {
  try {
    validateOperation(op, op.workspaceId)
    const record = op.record
    if (record.kind === 'page' && recordHash({ ...record, page: { ...record.page, content: normalizeDoc(record.page.content) } }) !== op.hash) throw Error('Unsupported document')
  } catch { fail('INVALID_CONTENT', 'Documento local contém estrutura ou campos incompatíveis com a sincronização.') }
}

export function inspectContent(value: unknown, config: SyncConfig, policy: (id: string) => Policy, inline?: InlineImage) {
  let embeddedImages = 0, embeddedBytes = 0, duplicateImages = 0
  let detectedDataUrls = 0, embeddedEncodedBytes = 0, unsupportedDataUrls = 0
  const inspect = (v: unknown, depth = 0) => {
    if (depth > 100) return
    if (typeof v === 'string') {
      for (const match of v.matchAll(/data:([^;,\s]*)(?:;[^,\s]*)?,([a-z0-9+/=%\r\n-]+)/gi)) {
        detectedDataUrls++; embeddedEncodedBytes += Buffer.byteLength(match[0])
        if (!['image/png','image/jpeg','image/gif','image/webp'].includes(match[1].toLowerCase())) unsupportedDataUrls++
      }
    } else if (Array.isArray(v)) { for (const child of v) inspect(child, depth + 1) }
    else if (v && typeof v === 'object') { for (const child of Object.values(v)) inspect(child, depth + 1) }
  }
  inspect(value)
  const hashes = new Set<string>()
  const content = sanitize(value, config, policy, false, 0, (id, mime, bytes) => {
    embeddedImages++; embeddedBytes += bytes.length
    const hash = digest(bytes)
    if (hashes.has(hash)) duplicateImages++
    hashes.add(hash)
    return inline ? inline(id, mime, bytes) : `/api/uploads/${id}`
  })
  // Only identifiers/counts are returned; never include note bodies in diagnostics.
  const serialized = JSON.stringify(content)
  return { content, embeddedImages, embeddedBytes, duplicateImages, detectedDataUrls, embeddedEncodedBytes, unsupportedDataUrls,
    attachments: extractAttachmentRefs(content).size,
    localOnlyPlaceholders: (serialized.match(/cathub-local:[a-f0-9]{64}/g) || []).length }
}
