import {
  DEFAULT_REPO,
  fetchGitHubReleases,
  resolveDownloadAsset
} from '../lib/releases.js'

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    res.status(204).end()
    return
  }

  const target = Array.isArray(req.query?.target) ? req.query.target[0] : req.query?.target || 'auto'
  const requestedTag = Array.isArray(req.query?.tag) ? req.query.tag[0] : req.query?.tag || ''
  const userAgent = req.headers?.['user-agent'] || ''
  const repo = DEFAULT_REPO

  const token = process.env.GITHUB_TOKEN || ''
  const result = await fetchGitHubReleases({ repo, token, includeApiUrl: Boolean(token) })
  const release = requestedTag
    ? (result.releases || []).find((r) => r.tag === requestedTag) || null
    : result.latest
  if (!result.ok || !release) {
    res.setHeader('Cache-Control', 'no-store')
    res.status(503).json({
      ok: false,
      error: result.error || 'Nenhuma release publicada ainda no GitHub.'
    })
    return
  }

  const asset = resolveDownloadAsset(release, target, userAgent)
  if (!asset || !asset.downloadUrl) {
    res.setHeader('Cache-Control', 'no-store')
    res.status(404).json({
      ok: false,
      version: release.version,
      tag: release.tag,
      error: `Instalador "${target}" não disponível na versão ${release.tag}.`,
      available: (release.assets || []).map((a) => ({
        slug: a.slug,
        name: a.name,
        label: a.label
      }))
    })
    return
  }

  // For private GitHub repos with GITHUB_TOKEN, resolve a short-lived signed download URL
  // via the GitHub Assets API so the browser downloads directly without exposing the token.
  let redirectUrl = asset.downloadUrl
  if (token && asset.apiUrl) {
    try {
      const signedRes = await fetch(asset.apiUrl, {
        method: 'GET',
        redirect: 'manual',
        headers: {
          Accept: 'application/octet-stream',
          Authorization: `Bearer ${token}`,
          'User-Agent': 'CatHub-Downloads-Portal'
        }
      })
      const signedLocation = signedRes.headers.get('location')
      if (signedRes.status >= 300 && signedRes.status < 400 && signedLocation) {
        redirectUrl = signedLocation
      }
    } catch {
      // Fall back to direct browser_download_url
    }
  }

  // Never cache the redirect in the browser so the permanent link always resolves to the latest binary.
  res.setHeader('Cache-Control', 'no-store, max-age=0')
  res.setHeader('X-CatHub-Version', release.version || '')
  res.setHeader('X-CatHub-Asset', asset.name || '')
  res.setHeader('Location', redirectUrl)
  res.status(302).end()
}
