const DEFAULT_REPO = process.env.GITHUB_REPO || '1mn3s/Catstudy'

function classifyAsset(asset) {
  const name = String(asset.name || '')
  const lower = name.toLowerCase()
  const base = {
    name,
    size: Number(asset.size || 0),
    downloadUrl: asset.browser_download_url
  }
  if (lower.endsWith('.apk')) return { ...base, platform: 'android', kind: 'android-apk', label: 'Android (.apk)' }
  if (lower.endsWith('.aab')) return { ...base, platform: 'android', kind: 'android-aab', label: 'Google Play (.aab)' }
  if (lower.endsWith('.exe')) {
    const portable = lower.includes('portable')
    return {
      ...base,
      platform: 'windows',
      kind: portable ? 'windows-portable' : 'windows-setup',
      label: portable ? 'Windows Portátil (.exe)' : 'Windows Instalador (.exe)'
    }
  }
  if (lower.endsWith('.appimage')) return { ...base, platform: 'linux', kind: 'linux-appimage', label: 'Linux AppImage (.AppImage)' }
  if (lower.endsWith('.deb')) return { ...base, platform: 'linux', kind: 'linux-deb', label: 'Linux Debian/Ubuntu (.deb)' }
  if (lower.includes('sha256')) return { ...base, platform: 'all', kind: 'checksums', label: 'SHA-256 Checksums' }
  return null
}

function serializeRelease(rel) {
  const assets = (rel.assets || []).map(classifyAsset).filter(Boolean)
  return {
    tag: rel.tag_name,
    version: String(rel.tag_name || '').replace(/^v/i, ''),
    name: rel.name || rel.tag_name,
    prerelease: Boolean(rel.prerelease),
    publishedAt: rel.published_at,
    notes: rel.body || '',
    releaseUrl: rel.html_url,
    assets
  }
}

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    res.status(204).end()
    return
  }

  const repo = DEFAULT_REPO
  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'CatHub-Downloads-Portal'
  }
  if (process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`
  }

  try {
    const response = await fetch(`https://api.github.com/repos/${repo}/releases?per_page=10`, {
      headers
    })
    if (!response.ok) {
      res.status(502).json({
        ok: false,
        repo,
        error: `GitHub API retornou HTTP ${response.status}`
      })
      return
    }
    const raw = await response.json()
    const published = (Array.isArray(raw) ? raw : []).filter((r) => !r.draft).map(serializeRelease)
    const latest = published[0] || null

    res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=120')
    res.status(200).json({
      ok: true,
      repo,
      fetchedAt: new Date().toISOString(),
      latest,
      releases: published
    })
  } catch (err) {
    res.status(500).json({
      ok: false,
      repo,
      error: err instanceof Error ? err.message : 'Erro ao consultar releases no GitHub'
    })
  }
}
