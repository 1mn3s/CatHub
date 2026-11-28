const loopback = new Set(['localhost', '127.0.0.1', '[::1]'])

export function parseConfiguredOrigins(configured: string): string[] {
  return configured
    .split(',')
    .map((entry) => entry.trim().replace(/\/+$/, ''))
    .filter(Boolean)
}

export function allowedOrigin(
  origin: string,
  configured: string,
  requestOrigin: string,
  development: boolean,
  apiPort: number,
  extraOrigins: string[] = []
) {
  const configuredList = parseConfiguredOrigins(configured)
  const targets = configuredList.length ? configuredList : [requestOrigin]
  if (targets.includes(origin) || extraOrigins.includes(origin)) return true
  if (!development) return false
  try {
    const candidate = new URL(origin)
    if (candidate.origin !== origin || !loopback.has(candidate.hostname)) return false
    for (const target of targets) {
      try {
        const expected = new URL(target)
        if (!loopback.has(expected.hostname)) continue
        if (candidate.protocol !== expected.protocol) continue
        if (candidate.port === expected.port || candidate.port === String(apiPort)) return true
      } catch {
        continue
      }
    }
    return false
  } catch {
    return false
  }
}
