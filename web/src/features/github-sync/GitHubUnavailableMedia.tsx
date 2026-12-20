import { fetchWithProfile } from '../../api'
import { Film, ImageOff, RefreshCw } from 'lucide-react'
import { isLocalOnlyMediaUrl } from './api'

type Props = {
  kind: 'video' | 'image'
  filename?: string | null
  sizeBytes?: number | null
  originalSrc?: string | null
  onRetry?: () => void
}

export function formatLocalFileSize(bytes: number | null | undefined): string | null {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) return null
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let value = bytes
  let idx = 0
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024
    idx += 1
  }
  const formatted = new Intl.NumberFormat('pt-BR', {
    minimumFractionDigits: idx >= 2 ? 2 : 0,
    maximumFractionDigits: idx >= 2 ? 2 : 0
  }).format(value)
  return `${formatted} ${units[idx]}`
}

export function inferMediaDisplayName(
  filename: string | null | undefined,
  src: string | null | undefined,
  kind: 'video' | 'image'
): string {
  const clean = typeof filename === 'string' ? filename.trim() : ''
  if (clean) return clean
  if (typeof src === 'string' && src.trim()) {
    const cleanUrl = src.split('?')[0]
    const last = cleanUrl.split('/').filter(Boolean).pop()
    if (last && last.length <= 80) {
      try {
        return decodeURIComponent(last)
      } catch {
        return last
      }
    }
  }
  return kind === 'video' ? 'Vídeo local' : 'Imagem local'
}

export function GitHubUnavailableMedia({
  kind,
  filename,
  sizeBytes,
  originalSrc,
  onRetry
}: Props) {
  const displayName = inferMediaDisplayName(filename, originalSrc, kind)
  const sizeLabel = formatLocalFileSize(sizeBytes)

  return (
    <div
      className="ghs-media-unavailable"
      data-unavailable-media={kind}
      data-original-src={originalSrc || undefined}
      role="status"
      aria-label={`${displayName} — disponível apenas no dispositivo de origem`}
    >
      <div className="ghs-media-unavailable-icon" aria-hidden="true">
        {kind === 'video' ? <Film size={16} /> : <ImageOff size={16} />}
      </div>
      <div className="ghs-media-unavailable-body">
        <div className="ghs-media-unavailable-title" title={displayName}>
          {displayName}
        </div>
        {sizeLabel && <div className="ghs-media-unavailable-sub">{sizeLabel}</div>}
        <div className="ghs-media-unavailable-sub">
          Disponível apenas no dispositivo de origem.
        </div>
      </div>
      {onRetry && (
        <div className="ghs-media-unavailable-actions">
          <button type="button" className="btn ghost sm" onClick={onRetry}>
            <RefreshCw size={12} />
            Verificar
          </button>
        </div>
      )}
    </div>
  )
}

type ProbeResult = {
  available: boolean
  sizeBytes: number | null
}

const probeCache = new Map<string, ProbeResult>()
const inflightProbes = new Map<string, Promise<ProbeResult>>()
const MAX_PROBE_CACHE = 200

export function invalidateLocalAssetProbe(src: string | null | undefined) {
  if (src) probeCache.delete(src)
}

/**
 * Checks whether a local workspace asset or upload exists on this device via HEAD,
 * without fetching or downloading video/image bytes.
 */
export async function probeLocalAssetAvailability(src: string): Promise<ProbeResult> {
  if (!src || !isLocalOnlyMediaUrl(src)) {
    return { available: true, sizeBytes: null }
  }
  const cached = probeCache.get(src)
  if (cached) return cached

  const existing = inflightProbes.get(src)
  if (existing) return existing

  const promise = fetchWithProfile(src, { method: 'HEAD', credentials: 'same-origin' })
    .then((res) => {
      const lengthHeader = res.headers.get('content-length')
      const parsedLen = lengthHeader ? Number(lengthHeader) : NaN
      const result: ProbeResult = {
        available: res.ok,
        sizeBytes: Number.isFinite(parsedLen) && parsedLen > 0 ? parsedLen : null
      }
      if (probeCache.size >= MAX_PROBE_CACHE) {
        const firstKey = probeCache.keys().next().value
        if (firstKey) probeCache.delete(firstKey)
      }
      probeCache.set(src, result)
      return result
    })
    .catch(() => {
      // Network/abort error while probing local server: don't cache permanently as missing
      return { available: false, sizeBytes: null }
    })
    .finally(() => {
      inflightProbes.delete(src)
    })

  inflightProbes.set(src, promise)
  return promise
}
