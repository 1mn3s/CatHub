import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildDirectLinks,
  classifyAsset,
  detectTargetFromUserAgent,
  fetchGitHubReleases,
  pickLatestRelease,
  resolveDownloadAsset,
  serializeRelease
} from './lib/releases.js'
import downloadHandler from './api/download.js'
import latestHandler from './api/latest.js'

const sampleRelease = serializeRelease({
  tag_name: 'v1.2.0',
  name: 'CatHub v1.2.0',
  prerelease: false,
  published_at: '2026-11-28T10:00:00Z',
  body: 'Novidades da 1.2.0',
  html_url: 'https://github.com/1mn3s/CatHub/releases/tag/v1.2.0',
  assets: [
    {
      name: 'CatHub-1.2.0-windows-x64-setup.exe',
      size: 62_000_000,
      browser_download_url: 'https://github.com/1mn3s/CatHub/releases/download/v1.2.0/CatHub-1.2.0-windows-x64-setup.exe'
    },
    {
      name: 'CatHub-1.2.0-windows-x64-portable.exe',
      size: 60_000_000,
      browser_download_url: 'https://github.com/1mn3s/CatHub/releases/download/v1.2.0/CatHub-1.2.0-windows-x64-portable.exe'
    },
    {
      name: 'CatHub-1.2.0-linux-amd64.AppImage',
      size: 65_000_000,
      browser_download_url: 'https://github.com/1mn3s/CatHub/releases/download/v1.2.0/CatHub-1.2.0-linux-amd64.AppImage'
    },
    {
      name: 'CatHub-1.2.0-linux-amd64.deb',
      size: 61_000_000,
      browser_download_url: 'https://github.com/1mn3s/CatHub/releases/download/v1.2.0/CatHub-1.2.0-linux-amd64.deb'
    },
    {
      name: 'CatHub-1.2.0-android.apk',
      size: 12_000_000,
      browser_download_url: 'https://github.com/1mn3s/CatHub/releases/download/v1.2.0/CatHub-1.2.0-android.apk'
    },
    {
      name: 'SHA256SUMS.txt',
      size: 512,
      browser_download_url: 'https://github.com/1mn3s/CatHub/releases/download/v1.2.0/SHA256SUMS.txt'
    }
  ]
})

test('portal classifies assets, prefers stable release, and resolves direct download targets', () => {
  assert.equal(classifyAsset({ name: 'latest.json', browser_download_url: 'https://x/latest.json' }), null)
  const pre = serializeRelease({ tag_name: 'v1.3.0-beta.1', prerelease: true, assets: [] })
  assert.equal(pickLatestRelease([pre, sampleRelease])?.tag, 'v1.2.0')
  assert.equal(pickLatestRelease([pre])?.tag, 'v1.3.0-beta.1')

  assert.equal(detectTargetFromUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64)'), 'windows')
  assert.equal(detectTargetFromUserAgent('Mozilla/5.0 (Linux; Android 14; Pixel 8)'), 'android')
  assert.equal(detectTargetFromUserAgent('Mozilla/5.0 (X11; Ubuntu; Linux x86_64)'), 'linux')

  assert.equal(resolveDownloadAsset(sampleRelease, 'windows')?.slug, 'windows')
  assert.equal(resolveDownloadAsset(sampleRelease, 'windows-portable')?.slug, 'windows-portable')
  assert.equal(resolveDownloadAsset(sampleRelease, 'linux')?.slug, 'linux')
  assert.equal(resolveDownloadAsset(sampleRelease, 'linux-deb')?.slug, 'linux-deb')
  assert.equal(resolveDownloadAsset(sampleRelease, 'android')?.slug, 'android')
  assert.equal(resolveDownloadAsset(sampleRelease, 'checksums')?.slug, 'checksums')
  assert.equal(
    resolveDownloadAsset(sampleRelease, 'auto', 'Mozilla/5.0 (Linux; Android 15)')?.slug,
    'android'
  )

  const links = buildDirectLinks('https://cathub.vercel.app', sampleRelease)
  assert.equal(links.windows, 'https://cathub.vercel.app/download/windows')
  assert.equal(links.android, 'https://cathub.vercel.app/download/android')
  assert.equal(links.auto, 'https://cathub.vercel.app/download/auto')
})

test('Arch packages, RPM and terminal installer have distinct permanent downloads', () => {
  const assets = [
    { name: 'CatHub-1.2.1-archlinux-x86_64.pkg.tar.zst', downloadUrl: 'https://example.com/arch' },
    { name: 'CatHub-1.2.1-linux-x86_64.rpm', downloadUrl: 'https://example.com/rpm' },
    { name: 'install-linux.sh', downloadUrl: 'https://example.com/install' }
  ].map(classifyAsset)
  assert.equal(resolveDownloadAsset({ assets }, 'arch')?.downloadUrl, 'https://example.com/arch')
  assert.equal(resolveDownloadAsset({ assets }, 'endeavouros')?.slug, 'linux-arch')
  assert.equal(resolveDownloadAsset({ assets }, 'archlinux')?.slug, 'linux-arch')
  assert.equal(resolveDownloadAsset({ assets }, 'linux-arch')?.kind, 'linux-arch')
  assert.equal(resolveDownloadAsset({ assets }, 'rpm')?.downloadUrl, 'https://example.com/rpm')
  assert.equal(resolveDownloadAsset({ assets }, 'fedora')?.slug, 'linux-rpm')
  assert.equal(resolveDownloadAsset({ assets }, 'linux-rpm')?.kind, 'linux-rpm')
  assert.equal(resolveDownloadAsset({ assets }, 'install-linux')?.kind, 'linux-installer')
  assert.equal(resolveDownloadAsset({ assets: [] }, 'arch'), null)
  assert.equal(resolveDownloadAsset(sampleRelease, 'arch'), null)
  assert.equal(buildDirectLinks('https://example.com', { assets })['linux-arch'], 'https://example.com/download/linux-arch')
  assert.equal(buildDirectLinks('https://example.com', { assets })['linux-rpm'], 'https://example.com/download/linux-rpm')
})

test('portal falls back to releases/latest/download/latest.json when GitHub API is rate-limited', async () => {
  const seen = []
  const fetcher = async (url) => {
    seen.push(url)
    if (url.includes('api.github.com')) {
      return new Response(JSON.stringify({ message: 'API rate limit exceeded' }), { status: 403 })
    }
    return new Response(
      JSON.stringify({
        version: '1.2.0',
        tag: 'v1.2.0',
        prerelease: false,
        publishedAt: '2026-11-28T10:00:00Z',
        releaseUrl: 'https://github.com/1mn3s/CatHub/releases/tag/v1.2.0',
        assets: [
          {
            name: 'CatHub-1.2.0-android.apk',
            size: 12_000_000,
            downloadUrl: 'https://github.com/1mn3s/CatHub/releases/download/v1.2.0/CatHub-1.2.0-android.apk'
          }
        ]
      }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    )
  }

  const res = await fetchGitHubReleases({ repo: '1mn3s/CatHub', fetcher })
  assert.equal(res.ok, true)
  assert.equal(res.source, 'latest-manifest')
  assert.equal(res.latest?.version, '1.2.0')
  assert.equal(res.latest?.assets[0]?.slug, 'android')
  assert.equal(seen.length, 2)
})

test('portal serverless handlers (/api/latest and /api/download) redirect directly to newest asset without browser caching', async () => {
  const originalFetch = globalThis.fetch
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify([
        {
          tag_name: 'v1.2.0',
          name: 'CatHub v1.2.0',
          draft: false,
          prerelease: false,
          published_at: '2026-11-28T10:00:00Z',
          body: 'Notas',
          html_url: 'https://github.com/1mn3s/CatHub/releases/tag/v1.2.0',
          assets: [
            {
              name: 'CatHub-1.2.0-windows-x64-setup.exe',
              size: 62_000_000,
              browser_download_url:
                'https://github.com/1mn3s/CatHub/releases/download/v1.2.0/CatHub-1.2.0-windows-x64-setup.exe'
            },
            {
              name: 'CatHub-1.2.0-android.apk',
              size: 12_000_000,
              browser_download_url:
                'https://github.com/1mn3s/CatHub/releases/download/v1.2.0/CatHub-1.2.0-android.apk'
            }
          ]
        }
      ]),
      { status: 200, headers: { 'content-type': 'application/json' } }
    )

  const mockRes = () => {
    const out = { statusCode: 200, headers: {}, body: null }
    return {
      out,
      setHeader(k, v) {
        out.headers[k.toLowerCase()] = v
      },
      status(code) {
        out.statusCode = code
        return this
      },
      json(payload) {
        out.body = payload
        return this
      },
      end() {
        return this
      }
    }
  }

  try {
    const latestRes = mockRes()
    await latestHandler(
      { method: 'GET', query: {}, headers: { host: 'cathub.vercel.app', 'x-forwarded-proto': 'https' } },
      latestRes
    )
    assert.equal(latestRes.out.statusCode, 200)
    assert.equal(latestRes.out.body.ok, true)
    assert.equal(latestRes.out.body.latest.version, '1.2.0')
    assert.equal(latestRes.out.body.directLinks.windows, 'https://cathub.vercel.app/download/windows')
    assert.equal(
      latestRes.out.body.latest.assets[0].downloadUrl,
      'https://cathub.vercel.app/download/windows'
    )
    assert.equal(
      latestRes.out.body.latest.assets[0].githubDownloadUrl,
      'https://github.com/1mn3s/CatHub/releases/download/v1.2.0/CatHub-1.2.0-windows-x64-setup.exe'
    )

    const dlRes = mockRes()
    await downloadHandler(
      {
        method: 'GET',
        query: { target: 'auto' },
        headers: { 'user-agent': 'Mozilla/5.0 (Linux; Android 15; Pixel)' }
      },
      dlRes
    )
    assert.equal(dlRes.out.statusCode, 302)
    assert.equal(
      dlRes.out.headers.location,
      'https://github.com/1mn3s/CatHub/releases/download/v1.2.0/CatHub-1.2.0-android.apk'
    )
    assert.match(dlRes.out.headers['cache-control'], /no-store/)
    assert.equal(dlRes.out.headers['x-cathub-version'], '1.2.0')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('portal /api/download resolves signed GitHub asset URL for private repos when GITHUB_TOKEN is set', async () => {
  const originalFetch = globalThis.fetch
  const originalToken = process.env.GITHUB_TOKEN
  process.env.GITHUB_TOKEN = 'ghp_test_private_token'

  const calls = []
  globalThis.fetch = async (url, init) => {
    calls.push({ url, headers: init?.headers || {}, redirect: init?.redirect })
    if (String(url).includes('/releases?per_page=')) {
      return new Response(
        JSON.stringify([
          {
            tag_name: 'v1.2.0',
            name: 'CatHub v1.2.0',
            draft: false,
            prerelease: false,
            assets: [
              {
                name: 'CatHub-1.2.0-windows-x64-setup.exe',
                size: 62_000_000,
                url: 'https://api.github.com/repos/1mn3s/CatHub/releases/assets/999',
                browser_download_url:
                  'https://github.com/1mn3s/CatHub/releases/download/v1.2.0/CatHub-1.2.0-windows-x64-setup.exe'
              }
            ]
          }
        ]),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    }
    return new Response(null, {
      status: 302,
      headers: { location: 'https://objects.githubusercontent.com/signed-exe-download?sig=abc' }
    })
  }

  const out = { statusCode: 200, headers: {} }
  const res = {
    setHeader(k, v) {
      out.headers[k.toLowerCase()] = v
    },
    status(code) {
      out.statusCode = code
      return this
    },
    json(payload) {
      out.body = payload
      return this
    },
    end() {
      return this
    }
  }

  try {
    await downloadHandler(
      { method: 'GET', query: { target: 'windows' }, headers: {} },
      res
    )
    assert.equal(out.statusCode, 302)
    assert.equal(
      out.headers.location,
      'https://objects.githubusercontent.com/signed-exe-download?sig=abc'
    )
    assert.equal(calls.length, 2)
    assert.equal(calls[1].headers.Accept, 'application/octet-stream')
    assert.equal(calls[1].headers.Authorization, 'Bearer ghp_test_private_token')
    assert.equal(calls[1].redirect, 'manual')
  } finally {
    globalThis.fetch = originalFetch
    if (originalToken === undefined) delete process.env.GITHUB_TOKEN
    else process.env.GITHUB_TOKEN = originalToken
  }
})

test('portal /api/latest supports prerelease channel and /api/download resolves explicit ?tag=', async () => {
  const originalFetch = globalThis.fetch
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify([
        {
          tag_name: 'v1.3.0-beta.1',
          name: 'CatHub Beta',
          draft: false,
          prerelease: true,
          assets: [
            {
              name: 'CatHub-1.3.0-beta.1-windows-x64-setup.exe',
              size: 50_000_000,
              browser_download_url:
                'https://github.com/1mn3s/CatHub/releases/download/v1.3.0-beta.1/CatHub-1.3.0-beta.1-windows-x64-setup.exe'
            }
          ]
        },
        {
          tag_name: 'v1.2.2',
          name: 'CatHub Stable',
          draft: false,
          prerelease: false,
          assets: [
            {
              name: 'CatHub-1.2.2-windows-x64-setup.exe',
              size: 50_000_000,
              browser_download_url:
                'https://github.com/1mn3s/CatHub/releases/download/v1.2.2/CatHub-1.2.2-windows-x64-setup.exe'
            }
          ]
        }
      ]),
      { status: 200, headers: { 'content-type': 'application/json' } }
    )

  const makeRes = () => {
    const out = { statusCode: 200, headers: {}, body: null }
    return {
      out,
      setHeader(k, v) {
        out.headers[k.toLowerCase()] = v
      },
      status(code) {
        out.statusCode = code
        return this
      },
      json(payload) {
        out.body = payload
        return this
      },
      end() {
        return this
      }
    }
  }

  try {
    const betaRes = makeRes()
    await latestHandler(
      {
        method: 'GET',
        query: { channel: 'prerelease' },
        headers: { host: 'cathub-downloads.vercel.app', 'x-forwarded-proto': 'https' }
      },
      betaRes
    )
    assert.equal(betaRes.out.statusCode, 200)
    assert.equal(betaRes.out.body.latest.tag, 'v1.3.0-beta.1')
    assert.equal(
      betaRes.out.body.latest.assets[0].downloadUrl,
      'https://cathub-downloads.vercel.app/download/windows?tag=v1.3.0-beta.1'
    )

    const taggedDl = makeRes()
    await downloadHandler(
      { method: 'GET', query: { target: 'windows', tag: 'v1.3.0-beta.1' }, headers: {} },
      taggedDl
    )
    assert.equal(taggedDl.out.statusCode, 302)
    assert.equal(taggedDl.out.headers['x-cathub-version'], '1.3.0-beta.1')
    assert.match(taggedDl.out.headers.location, /v1\.3\.0-beta\.1/)
  } finally {
    globalThis.fetch = originalFetch
  }
})
