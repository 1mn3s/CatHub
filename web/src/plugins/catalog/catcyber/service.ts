export type CyberOpId =
  | 'to_base64'
  | 'from_base64'
  | 'to_hex'
  | 'from_hex'
  | 'url_encode'
  | 'url_decode'
  | 'rot13'
  | 'reverse'
  | 'json_pretty'
  | 'jwt_decode'
  | 'sha256'
  | 'sha512'
  | 'extract_iocs'
  | 'entropy'

export const CYBER_OPERATIONS: ReadonlyArray<{ id: CyberOpId; label: string }> = [
  { id: 'to_base64', label: 'To Base64' },
  { id: 'from_base64', label: 'From Base64' },
  { id: 'to_hex', label: 'To Hex' },
  { id: 'from_hex', label: 'From Hex' },
  { id: 'url_encode', label: 'URL Encode' },
  { id: 'url_decode', label: 'URL Decode' },
  { id: 'rot13', label: 'ROT13' },
  { id: 'reverse', label: 'Reverse Text' },
  { id: 'json_pretty', label: 'JSON Beautify' },
  { id: 'jwt_decode', label: 'JWT Decode (sem verificar assinatura)' },
  { id: 'sha256', label: 'SHA-256 Hash' },
  { id: 'sha512', label: 'SHA-512 Hash' },
  { id: 'extract_iocs', label: 'Extrair IPs / URLs / E-mails' },
  { id: 'entropy', label: 'Entropia de Shannon (bits/char)' }
]

export function shannonEntropy(input: string): number {
  if (!input.length) return 0
  const freq = new Map<string, number>()
  for (const ch of input) freq.set(ch, (freq.get(ch) || 0) + 1)
  let h = 0
  for (const count of freq.values()) {
    const p = count / input.length
    h -= p * Math.log2(p)
  }
  return h
}

async function digestHex(algo: 'SHA-256' | 'SHA-512', text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text)
  const hash = await globalThis.crypto.subtle.digest(algo, bytes)
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('')
}

function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin)
}

function base64ToUtf8(b64: string): string {
  const normalized = b64.trim().replace(/-/g, '+').replace(/_/g, '/')
  const bin = atob(normalized)
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0))
  return new TextDecoder().decode(bytes)
}

export async function runCyberRecipe(input: string, ops: CyberOpId[]): Promise<string> {
  let curr = input
  for (const op of ops) {
    switch (op) {
      case 'to_base64':
        curr = utf8ToBase64(curr)
        break
      case 'from_base64':
        curr = base64ToUtf8(curr)
        break
      case 'to_hex':
        curr = Array.from(new TextEncoder().encode(curr), (b) => b.toString(16).padStart(2, '0')).join(' ')
        break
      case 'from_hex': {
        const clean = curr.replace(/[^0-9a-fA-F]/g, '')
        if (clean.length % 2 !== 0) throw new Error('Hex inválido (comprimento ímpar).')
        const bytes = new Uint8Array(clean.length / 2)
        for (let i = 0; i < clean.length; i += 2) bytes[i / 2] = parseInt(clean.slice(i, i + 2), 16)
        curr = new TextDecoder().decode(bytes)
        break
      }
      case 'url_encode':
        curr = encodeURIComponent(curr)
        break
      case 'url_decode':
        curr = decodeURIComponent(curr)
        break
      case 'rot13':
        curr = curr.replace(/[a-zA-Z]/g, (c) => {
          const base = c <= 'Z' ? 65 : 97
          return String.fromCharCode(((c.charCodeAt(0) - base + 13) % 26) + base)
        })
        break
      case 'reverse':
        curr = Array.from(curr).reverse().join('')
        break
      case 'json_pretty':
        curr = JSON.stringify(JSON.parse(curr), null, 2)
        break
      case 'jwt_decode': {
        const parts = curr.trim().split('.')
        if (parts.length < 2) throw new Error('JWT deve ter header.payload.signature')
        const header = JSON.parse(base64ToUtf8(parts[0]))
        const payload = JSON.parse(base64ToUtf8(parts[1]))
        curr = JSON.stringify({ header, payload, signature: parts[2] || '' }, null, 2)
        break
      }
      case 'sha256':
        curr = await digestHex('SHA-256', curr)
        break
      case 'sha512':
        curr = await digestHex('SHA-512', curr)
        break
      case 'extract_iocs': {
        const urls = curr.match(/https?:\/\/[^\s"'<>]+/g) ?? []
        const ips = curr.match(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g) ?? []
        const emails = curr.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) ?? []
        curr = JSON.stringify({ urls: [...new Set(urls)], ips: [...new Set(ips)], emails: [...new Set(emails)] }, null, 2)
        break
      }
      case 'entropy':
        curr = `Entropia de Shannon: ${shannonEntropy(curr).toFixed(4)} bits/caractere (tamanho: ${curr.length})`
        break
    }
  }
  return curr
}
