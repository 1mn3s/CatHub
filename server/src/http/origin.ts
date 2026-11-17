const loopback = new Set(['localhost', '127.0.0.1', '[::1]'])

export function allowedOrigin(
  origin: string,
  configured: string,
  requestOrigin: string,
  development: boolean,
  apiPort: number
) {
  const target = configured || requestOrigin
  if (origin === target) return true
  if (!development) return false
  try {
    const candidate = new URL(origin),
      expected = new URL(target)
    if (
      candidate.origin !== origin ||
      !loopback.has(candidate.hostname) ||
      !loopback.has(expected.hostname)
    )
      return false
    if (candidate.protocol !== expected.protocol) return false
    return candidate.port === expected.port || candidate.port === String(apiPort)
  } catch {
    return false
  }
}
