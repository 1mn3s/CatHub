import { fail, MAX_LOCAL_NOTE_BYTES, MAX_NOTE_BYTES } from './types.js'

// Check depth before JSON.parse or recursive canonical hashing, including JSON
// stored in plugin strings (checked again when sanitize enters those strings).
export function checkLocalJson(text: string) {
  if (Buffer.byteLength(text) > MAX_LOCAL_NOTE_BYTES) fail('LOCAL_NOTE_TOO_LARGE', 'Nota excede o limite local de processamento de 24 MiB.', 413)
  let depth = 0
  const tokens = /["{}[\]]/g
  let token: RegExpExecArray | null
  while ((token = tokens.exec(text))) {
    const c = token[0]
    if (c === '"') {
      // Skip large Base64/text strings with native indexOf, without allocating
      // substrings or visiting each payload character in JavaScript.
      let end = tokens.lastIndex - 1
      while ((end = text.indexOf('"', end + 1)) !== -1) {
        let escapes = 0
        for (let i = end - 1; i >= 0 && text[i] === '\\'; i--) escapes++
        if (escapes % 2 === 0) break
      }
      if (end === -1) break // JSON.parse will reject the malformed string.
      tokens.lastIndex = end + 1
    } else if (c === '[' || c === '{') {
      if (++depth > 100) fail('INVALID_CONTENT', 'Conteúdo excede o limite de profundidade.')
    } else depth--
  }
}
export function checkWireBytes(bytes: number) {
  if (bytes > MAX_NOTE_BYTES) fail('NOTE_TOO_LARGE', 'Conteúdo serializado excede o limite de 8 MiB do GitHub Sync.', 413)
}
