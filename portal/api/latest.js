import {
  DEFAULT_REPO,
  buildDirectLinks,
  fetchGitHubReleases
} from '../lib/releases.js'

function requestOrigin(req) {
  const proto = req.headers?.['x-forwarded-proto'] || 'https'
  const host = req.headers?.['x-forwarded-host'] || req.headers?.host || ''
  return host ? `${proto}://${host}` : ''
}

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    res.status(204).end()
    return
  }

  const repo = DEFAULT_REPO
  const forceRefresh = req.query?.refresh === '1' || req.query?.refresh === 'true'
  const result = await fetchGitHubReleases({ repo })

  if (!result.ok) {
    res.setHeader('Cache-Control', 'no-store')
    res.status(502).json({
      ok: false,
      repo,
      error: result.error
    })
    return
  }

  const origin = requestOrigin(req)
  const directLinks = buildDirectLinks(origin, result.latest)
  const latestWithPortalDownloads = result.latest
    ? {
        ...result.latest,
        assets: (result.latest.assets || []).map((asset) => ({
          ...asset,
          githubDownloadUrl: asset.downloadUrl,
          downloadUrl:
            origin && asset.slug ? `${origin}/download/${asset.slug}` : asset.downloadUrl
        }))
      }
    : null

  res.setHeader(
    'Cache-Control',
    forceRefresh ? 'no-store' : 'public, s-maxage=60, stale-while-revalidate=300'
  )
  res.status(200).json({
    ok: true,
    repo,
    source: result.source,
    fetchedAt: new Date().toISOString(),
    latest: latestWithPortalDownloads,
    directLinks,
    releases: result.releases
  })
}
