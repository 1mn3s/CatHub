export const DEFAULT_REPO = process.env.GITHUB_REPO?.trim() || '1mn3s/CatHub'

export const DOWNLOAD_SLUGS = {
  'windows-setup': 'windows',
  'windows-portable': 'windows-portable',
  'linux-appimage': 'linux',
  'linux-deb': 'linux-deb',
  'linux-rpm': 'linux-rpm',
  'linux-arch': 'linux-arch',
  'linux-installer': 'install-linux',
  'android-apk': 'android',
  'android-aab': 'android-aab',
  checksums: 'checksums'
}

export function classifyAsset(asset) {
  const name = String(asset?.name || '').trim()
  const downloadUrl = String(asset?.browser_download_url || asset?.downloadUrl || '').trim()
  if (!name || !downloadUrl) return null
  const lower = name.toLowerCase()
  const base = {
    name,
    size: Number(asset?.size || 0),
    downloadUrl,
    apiUrl: asset?.url || null
  }
  if (lower.endsWith('.apk')) {
    return {
      ...base,
      platform: 'android',
      kind: 'android-apk',
      slug: DOWNLOAD_SLUGS['android-apk'],
      label: 'Android (.apk)'
    }
  }
  if (lower.endsWith('.aab')) {
    return {
      ...base,
      platform: 'android',
      kind: 'android-aab',
      slug: DOWNLOAD_SLUGS['android-aab'],
      label: 'Google Play (.aab)'
    }
  }
  if (lower.endsWith('.exe')) {
    const portable = lower.includes('portable')
    const kind = portable ? 'windows-portable' : 'windows-setup'
    return {
      ...base,
      platform: 'windows',
      kind,
      slug: DOWNLOAD_SLUGS[kind],
      label: portable ? 'Windows Portátil (.exe)' : 'Windows Instalador (.exe)'
    }
  }
  if (lower.endsWith('.appimage')) {
    return {
      ...base,
      platform: 'linux',
      kind: 'linux-appimage',
      slug: DOWNLOAD_SLUGS['linux-appimage'],
      label: 'Linux AppImage (.AppImage)'
    }
  }
  if (lower.endsWith('.deb')) {
    return {
      ...base,
      platform: 'linux',
      kind: 'linux-deb',
      slug: DOWNLOAD_SLUGS['linux-deb'],
      label: 'Linux Debian/Ubuntu (.deb)'
    }
  }
  if (lower.endsWith('.rpm')) {
    return {
      ...base,
      platform: 'linux',
      kind: 'linux-rpm',
      slug: DOWNLOAD_SLUGS['linux-rpm'],
      label: 'Linux Fedora/openSUSE (.rpm)'
    }
  }
  if (lower.endsWith('.pkg.tar.zst')) {
    return { ...base, platform: 'linux', kind: 'linux-arch', slug: DOWNLOAD_SLUGS['linux-arch'], label: 'Arch Linux / EndeavourOS (.pkg.tar.zst)' }
  }
  if (lower === 'install-linux.sh') {
    return { ...base, platform: 'linux', kind: 'linux-installer', slug: DOWNLOAD_SLUGS['linux-installer'], label: 'Instalador Linux (terminal)' }
  }
  if (lower.includes('sha256')) {
    return {
      ...base,
      platform: 'all',
      kind: 'checksums',
      slug: DOWNLOAD_SLUGS.checksums,
      label: 'SHA-256 Checksums'
    }
  }
  return null
}

export function serializeRelease(rel, { includeApiUrl = false } = {}) {
  const assets = (rel?.assets || [])
    .map(classifyAsset)
    .filter(Boolean)
    .map((asset) => {
      if (includeApiUrl) return asset
      const { apiUrl: _apiUrl, ...pub } = asset
      return pub
    })
  const tag = String(rel?.tag_name || rel?.tag || '').trim()
  return {
    tag,
    version: String(rel?.version || tag).replace(/^v/i, ''),
    name: rel?.name || tag,
    prerelease: Boolean(rel?.prerelease),
    publishedAt: rel?.published_at || rel?.publishedAt || null,
    notes: rel?.body ?? rel?.notes ?? '',
    releaseUrl: rel?.html_url || rel?.releaseUrl || '',
    assets
  }
}

export function pickLatestRelease(releases) {
  if (!Array.isArray(releases) || !releases.length) return null
  return releases.find((r) => !r.prerelease) || releases[0]
}

export function detectTargetFromUserAgent(uaRaw) {
  const ua = String(uaRaw || '').toLowerCase()
  if (ua.includes('android')) return 'android'
  if (ua.includes('windows')) return 'windows'
  if (ua.includes('linux')) return 'linux'
  return 'windows'
}

export function resolveDownloadAsset(release, rawTarget, userAgent = '') {
  const assets = Array.isArray(release?.assets) ? release.assets : []
  if (!assets.length) return null
  const normalized = String(rawTarget || 'auto').trim().toLowerCase()
  const target =
    !normalized || normalized === 'auto' || normalized === 'latest'
      ? detectTargetFromUserAgent(userAgent)
      : normalized

  const byKind = (kind) => assets.find((a) => a.kind === kind) || null

  switch (target) {
    case 'windows':
    case 'win':
    case 'windows-setup':
    case 'setup':
      return byKind('windows-setup') || byKind('windows-portable')
    case 'windows-portable':
    case 'portable':
      return byKind('windows-portable') || byKind('windows-setup')
    case 'linux':
    case 'linux-appimage':
    case 'appimage':
      return byKind('linux-appimage') || byKind('linux-deb')
    case 'arch':
    case 'archlinux':
    case 'endeavouros':
    case 'linux-arch':
      return byKind('linux-arch')
    case 'linux-rpm':
    case 'rpm':
    case 'fedora':
    case 'opensuse':
      return byKind('linux-rpm') || byKind('linux-appimage')
    case 'install-linux':
    case 'linux-installer':
      return byKind('linux-installer')
    case 'linux-deb':
    case 'deb':
    case 'ubuntu':
    case 'debian':
      return byKind('linux-deb') || byKind('linux-appimage')
    case 'android':
    case 'apk':
    case 'android-apk':
      return byKind('android-apk')
    case 'android-aab':
    case 'aab':
      return byKind('android-aab') || byKind('android-apk')
    case 'checksums':
    case 'sha256':
      return byKind('checksums')
    default:
      return assets.find((a) => a.slug === target || a.name.toLowerCase() === target) || null
  }
}

export function buildDirectLinks(baseOrigin, latest) {
  if (!latest) return {}
  const origin = String(baseOrigin || '').replace(/\/+$/, '')
  const links = {}
  for (const asset of latest.assets || []) {
    if (!asset.slug) continue
    links[asset.slug] = origin ? `${origin}/download/${asset.slug}` : `/download/${asset.slug}`
  }
  links.auto = origin ? `${origin}/download/auto` : '/download/auto'
  return links
}

async function fetchJson(url, headers, fetcher, timeoutMs = 8000) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetcher(url, { headers, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Fetches published releases from GitHub API with automatic fallback to
 * `releases/latest/download/latest.json` (which does not consume GitHub API rate limit).
 */
export async function fetchGitHubReleases({
  repo = DEFAULT_REPO,
  token = process.env.GITHUB_TOKEN || '',
  includeApiUrl = false,
  fetcher = fetch
} = {}) {
  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'CatHub-Downloads-Portal'
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`
  }

  let apiStatus = null
  try {
    const res = await fetchJson(
      `https://api.github.com/repos/${repo}/releases?per_page=10`,
      headers,
      fetcher
    )
    apiStatus = res.status
    if (res.ok) {
      const raw = await res.json()
      const published = (Array.isArray(raw) ? raw : [])
        .filter((r) => !r.draft)
        .map((rel) => serializeRelease(rel, { includeApiUrl }))
      return {
        ok: true,
        source: 'github-api',
        repo,
        latest: pickLatestRelease(published),
        releases: published
      }
    }
  } catch {
    // Fall through to latest.json fallback
  }

  // Fallback: direct latest.json artifact (immune to GitHub REST API rate limits for public repos)
  try {
    const manifestUrl = `https://github.com/${repo}/releases/latest/download/latest.json`
    const fallbackRes = await fetchJson(
      manifestUrl,
      { Accept: 'application/json', 'User-Agent': 'CatHub-Downloads-Portal' },
      fetcher
    )
    if (fallbackRes.ok) {
      const manifest = await fallbackRes.json()
      if (manifest && (manifest.version || manifest.tag)) {
        const rel = serializeRelease(manifest)
        return {
          ok: true,
          source: 'latest-manifest',
          repo,
          latest: rel,
          releases: [rel]
        }
      }
    }
  } catch {
    // Both sources failed
  }

  const hint =
    (apiStatus === 404 || apiStatus === 401 || apiStatus === 403) && !token
      ? ' (se o repositório for privado, configure GITHUB_TOKEN na Vercel)'
      : ''

  return {
    ok: false,
    source: 'none',
    repo,
    latest: null,
    releases: [],
    error: apiStatus
      ? `GitHub API retornou HTTP ${apiStatus}${hint}`
      : 'Não foi possível consultar as releases no GitHub.'
  }
}
