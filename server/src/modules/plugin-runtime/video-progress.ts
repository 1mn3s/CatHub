export type VideoDownloadProgress = {
  stage: 'preparing' | 'downloading' | 'processing' | 'saving'
  downloadedBytes: number
  totalBytes: number | null
  speedBytesPerSecond: number | null
  etaSeconds: number | null
}

export const initialVideoProgress = (): VideoDownloadProgress => ({
  stage: 'preparing', downloadedBytes: 0, totalBytes: null,
  speedBytesPerSecond: null, etaSeconds: null
})

function nonnegative(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null
}

/** Only consume our machine-readable lines, never arbitrary extractor output. */
export function parseVideoProgress(line: string): VideoDownloadProgress | null {
  const marker = 'cathub-progress:'
  if (!line.startsWith(marker)) return null
  try {
    const value = JSON.parse(line.slice(marker.length))
    if (!value || typeof value !== 'object') return null
    const total = nonnegative(value.total_bytes) ?? nonnegative(value.total_bytes_estimate)
    return {
      stage: value.status === 'processing' ? 'processing' : 'downloading',
      downloadedBytes: nonnegative(value.downloaded_bytes) ?? 0,
      totalBytes: total && total > 0 ? total : null,
      speedBytesPerSecond: nonnegative(value.speed),
      etaSeconds: nonnegative(value.eta)
    }
  } catch { return null }
}
