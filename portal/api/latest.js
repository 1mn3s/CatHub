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
  const channel = req.query?.channel === 'prerelease' ? 'prerelease' : 'stable'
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
  const selectedLatest =
    channel === 'prerelease' && Array.isArray(result.releases) && result.releases.length > 0
      ? result.releases[0]
      : result.latest

  const rewriteReleaseAssets = (rel, includeTagQuery) =>
    rel
      ? {
          ...rel,
          assets: (rel.assets || []).map((asset) => ({
            ...asset,
            githubDownloadUrl: asset.downloadUrl,
            downloadUrl:
              origin && asset.slug
                ? includeTagQuery && rel.tag
                  ? `${origin}/download/${asset.slug}?tag=${encodeURIComponent(rel.tag)}`
                  : `${origin}/download/${asset.slug}`
                : asset.downloadUrl
          }))
        }
      : null

  const directLinks = buildDirectLinks(origin, selectedLatest)
  const latestWithPortalDownloads = rewriteReleaseAssets(
    selectedLatest,
    channel === 'prerelease' && selectedLatest?.tag !== result.latest?.tag
  )
  const releasesWithPortalDownloads = (result.releases || []).map((rel) =>
    rewriteReleaseAssets(rel, true)
  )

  res.setHeader(
    'Cache-Control',
    forceRefresh ? 'no-store' : 'public, s-maxage=60, stale-while-revalidate=300'
  )
  res.status(200).json({
    ok: true,
    repo,
    channel,
    source: result.source,
    fetchedAt: new Date().toISOString(),
    latest: latestWithPortalDownloads,
    directLinks,
    releases: releasesWithPortalDownloads
  })
}
