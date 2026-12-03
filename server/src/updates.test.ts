import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { compareSemver, isNewerVersion } from './modules/updates/semver.js'
import {
  checkForUpdates,
  classifyReleaseAssets,
  installDesktopUpdate,
  listRecentReleases,
  parseSha256Sums,
  pickRecommendedAsset,
  readUpdateConfig,
  saveUpdateConfig,
  toPublicUpdateConfig
} from './modules/updates/service.js'
import { desktopInstallerArguments, readUpdateInstallResult, validateInstallerVersion } from './modules/updates/service.js'

test('a stale executable cannot masquerade as a newer update by its download filename', () => {
  assert.doesNotThrow(() => validateInstallerVersion('1.2.6.0', 'v1.2.6'))
  assert.throws(() => validateInstallerVersion('1.2.5.0', 'v1.2.6'), /1\.2\.5/)
  assert.throws(() => validateInstallerVersion('', 'v1.2.6'), /desconhecida/)
})

test('desktop update preserves the actual installation and storage directories without shell quoting', () => {
  const args = desktopInstallerArguments({
    mode: 'silent', desktopExe: 'C:\\Users\\Test User\\CatHub\\CatHub.exe',
    dataDir: 'D:\\Meu estudo\\dados', uploadDir: 'D:\\Meu estudo\\anexos', runtimeBase: 'D:\\Meu estudo\\runtime'
  })
  // dirname uses the current platform's path semantics; the real launcher runs on Windows.
  if (process.platform === 'win32') assert.ok(args.includes('--install-dir=C:\\Users\\Test User\\CatHub'))
  assert.ok(args.includes('--data-dir=D:\\Meu estudo\\dados'))
  assert.ok(args.includes('--upload-dir=D:\\Meu estudo\\anexos'))
  assert.ok(args.includes('--runtime-dir=D:\\Meu estudo\\runtime'))
  assert.ok(args.includes('--update'))
  assert.ok(args.includes('--target-exe=C:\\Users\\Test User\\CatHub\\CatHub.exe'))
})

test('renamed portable executables remain the exact update target', () => {
  const executable = join(tmpdir(), 'Meu estudo', 'CatHub-1.2.6-windows-x64-portable.exe')
  const args = desktopInstallerArguments({ mode: 'silent', desktopExe: executable,
    dataDir: '/data', uploadDir: '/uploads', runtimeBase: '/runtime' })
  assert.ok(args.includes(`--target-exe=${executable}`))
})

test('update receipts reject a different running copy and ignore obsolete receipts', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cathub-update-copy-'))
  try {
    const executable = join(dir, 'installed', 'CatHub.exe')
    writeFileSync(join(dir, 'updates-install-result.json'), JSON.stringify({
      status: 'installed', version: '1.2.7', exePath: executable
    }))
    assert.equal(readUpdateInstallResult(dir, '1.2.7', executable)?.status, 'done')
    assert.match(readUpdateInstallResult(dir, '1.2.7', join(dir, 'old', 'CatHub.exe'))?.error || '', /outra cópia/)
    assert.equal(readUpdateInstallResult(dir, '1.2.8', executable), null)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('update success is confirmed by the running version, never by download or launcher alone', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cathub-update-confirmation-'))
  try {
    const record = (status: string, version: string, error = '') => writeFileSync(
      join(dir, 'updates-install-result.json'), JSON.stringify({ status, version, error })
    )
    assert.equal(readUpdateInstallResult(dir, '1.2.6'), null)
    record('launching', '1.2.6')
    assert.equal(readUpdateInstallResult(dir, '1.2.5')?.status, 'error')
    record('installed', '1.2.6')
    assert.equal(readUpdateInstallResult(dir, '1.2.5')?.status, 'error')
    assert.equal(readUpdateInstallResult(dir, '1.2.6')?.status, 'done')
    record('error', '1.2.6', 'Arquivo em uso')
    assert.equal(readUpdateInstallResult(dir, '1.2.6')?.error, 'Arquivo em uso')
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('semver compares stable and prerelease versions accurately', () => {
  assert.equal(compareSemver('2.0.0-alpha.6', '2.0.0-alpha.7'), -1)
  assert.equal(compareSemver('2.0.0-alpha.6', '2.0.0-beta.1'), -1)
  assert.equal(compareSemver('2.0.0-beta.1', '2.0.0'), -1)
  assert.equal(compareSemver('2.0.0', '2.0.0'), 0)
  assert.equal(compareSemver('2.1.0', '2.0.9'), 1)
  assert.equal(isNewerVersion('2.0.0-alpha.6', '2.0.0'), true)
  assert.equal(isNewerVersion('2.1.0', '2.0.9'), false)
  assert.equal(isNewerVersion('2.1.0', '2.1.0'), false)
})

test('classifyReleaseAssets categorizes Windows, Linux, Android and checksums', () => {
  const assets = classifyReleaseAssets([
    {
      name: 'CatHub-2.1.0-windows-x64-setup.exe',
      size: 42_000_000,
      browser_download_url: 'https://example.com/setup.exe'
    },
    {
      name: 'CatHub-2.1.0-windows-x64-portable.exe',
      size: 45_000_000,
      browser_download_url: 'https://example.com/portable.exe'
    },
    {
      name: 'CatHub-2.1.0-linux-amd64.AppImage',
      size: 44_000_000,
      browser_download_url: 'https://example.com/appimage'
    },
    {
      name: 'CatHub-2.1.0-linux-amd64.deb',
      size: 41_000_000,
      browser_download_url: 'https://example.com/deb'
    },
    {
      name: 'CatHub-2.1.0-android.apk',
      size: 4_500_000,
      browser_download_url: 'https://example.com/apk'
    },
    {
      name: 'SHA256SUMS.txt',
      size: 512,
      browser_download_url: 'https://example.com/sums'
    }
  ])

  assert.equal(assets.length, 6)
  assert.equal(pickRecommendedAsset(assets, 'windows')?.kind, 'windows-setup')
  assert.equal(pickRecommendedAsset(assets, 'linux')?.kind, 'linux-appimage')
  assert.equal(pickRecommendedAsset(assets, 'android')?.kind, 'android-apk')
})

test('updates list native Arch package, RPM and terminal installer as Linux assets', () => {
  const assets = classifyReleaseAssets([
    { name: 'CatHub-1.2.1-archlinux-x86_64.pkg.tar.zst', browser_download_url: 'https://example.com/arch' },
    { name: 'CatHub-1.2.1-linux-x86_64.rpm', browser_download_url: 'https://example.com/rpm' },
    { name: 'install-linux.sh', browser_download_url: 'https://example.com/install' }
  ])
  assert.deepEqual(assets.map(asset => [asset.platform, asset.kind]), [
    ['linux', 'linux-arch'], ['linux', 'linux-rpm'], ['linux', 'linux-installer']
  ])
})

test('update config persists safely and rejects invalid inputs', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cathub-updates-'))
  try {
    const initial = readUpdateConfig(dir)
    assert.equal(initial.autoCheckOnStart, true)
    assert.equal(initial.autoInstallOnStart, false)

    const saved = saveUpdateConfig(
      {
        repo: '1mn3s/CatHub',
        portalUrl: 'https://catstudy.vercel.app/',
        autoCheckOnStart: true,
        autoInstallOnStart: true
      },
      dir
    )
    assert.equal(saved.portalUrl, 'https://catstudy.vercel.app')
    assert.equal(saved.autoCheckOnStart, true)
    assert.equal(saved.autoInstallOnStart, true)
    assert.deepEqual(readUpdateConfig(dir), saved)

    assert.throws(() => saveUpdateConfig({ repo: 'invalid repo!' }, dir))
    assert.throws(() => saveUpdateConfig({ portalUrl: 'ftp://invalid.example.com' }, dir))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('checkForUpdates prefers portal URL and falls back cleanly to GitHub Releases', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cathub-updates-check-'))
  try {
    saveUpdateConfig({ repo: '1mn3s/CatHub', portalUrl: 'https://cathub-downloads.vercel.app' }, dir)

    const portalResult = await checkForUpdates({
      dataDir: dir,
      platformHint: 'android',
      currentVersion: '2.0.0-alpha.6',
      fetcher: async (url) => {
        assert.equal(String(url), 'https://cathub-downloads.vercel.app/api/latest')
        return new Response(
          JSON.stringify({
            latest: {
              version: '2.1.0',
              tag: 'v2.1.0',
              name: 'CatHub 2.1.0',
              publishedAt: '2026-11-28T00:00:00Z',
              notes: 'Novos instaladores!',
              releaseUrl: 'https://github.com/1mn3s/CatHub/releases/tag/v2.1.0',
              assets: [
                {
                  name: 'CatHub-2.1.0-android.apk',
                  size: 4100000,
                  downloadUrl: 'https://github.com/1mn3s/CatHub/releases/download/v2.1.0/CatHub-2.1.0-android.apk'
                }
              ]
            }
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      }
    })

    assert.equal(portalResult.ok, true)
    assert.equal(portalResult.source, 'portal')
    assert.equal(portalResult.updateAvailable, true)
    assert.equal(portalResult.recommendedAsset?.kind, 'android-apk')

    // When portal fails, falls back to GitHub prerelease list if /latest returns 404
    const fallbackResult = await checkForUpdates({
      dataDir: dir,
      platformHint: 'linux',
      currentVersion: '2.0.0-alpha.6',
      fetcher: async (url) => {
        const s = String(url)
        if (s.includes('vercel.app')) throw new Error('offline')
        if (s.endsWith('/releases/latest')) return new Response('Not Found', { status: 404 })
        return new Response(
          JSON.stringify([
            {
              tag_name: 'v2.0.0-alpha.7',
              name: 'CatHub 2.0.0-alpha.7',
              prerelease: true,
              published_at: '2026-11-28T01:00:00Z',
              body: 'Alpha Linux',
              html_url: 'https://github.com/1mn3s/CatHub/releases/tag/v2.0.0-alpha.7',
              assets: [
                {
                  name: 'CatHub-2.0.0-alpha.7-linux-amd64.AppImage',
                  size: 40000000,
                  browser_download_url: 'https://github.com/1mn3s/CatHub/releases/download/v2.0.0-alpha.7/CatHub.AppImage'
                }
              ]
            }
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      }
    })

    assert.equal(fallbackResult.ok, true)
    assert.equal(fallbackResult.source, 'github')
    assert.equal(fallbackResult.prerelease, true)
    assert.equal(fallbackResult.updateAvailable, true)
    assert.equal(fallbackResult.recommendedAsset?.kind, 'linux-appimage')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('parseSha256Sums and installDesktopUpdate verify SHA-256 and reject tampered downloads', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cathub-updates-sha-'))
  try {
    const fakeExe = Buffer.from('MZfake-installer-binary-payload')
    const validHash = createHash('sha256').update(fakeExe).digest('hex')
    const sumsText = `${validHash}  CatHub-1.0.6-windows-x64-setup.exe\n`
    const parsed = parseSha256Sums(sumsText)
    assert.equal(parsed.get('cathub-1.0.6-windows-x64-setup.exe'), validHash)

    saveUpdateConfig({ repo: '1mn3s/CatHub', channel: 'prerelease' }, dir)
    assert.equal(readUpdateConfig(dir).channel, 'prerelease')

    // Valid SHA-256 succeeds
    const okRes = await installDesktopUpdate({
      dataDir: dir,
      skipSpawn: true,
      assetName: 'CatHub-1.0.6-windows-x64-setup.exe',
      downloadUrl:
        'https://github.com/1mn3s/CatHub/releases/download/v1.0.6/CatHub-1.0.6-windows-x64-setup.exe',
      checksumUrl:
        'https://github.com/1mn3s/CatHub/releases/download/v1.0.6/SHA256SUMS.txt',
      fetcher: async (url) => {
        if (String(url).endsWith('SHA256SUMS.txt')) {
          return new Response(sumsText, { status: 200 })
        }
        return new Response(fakeExe, {
          status: 200,
          headers: { 'content-length': String(fakeExe.byteLength) }
        })
      }
    })
    assert.equal(okRes.ok, true)
    assert.equal(okRes.verifiedSha256, true)
    rmSync(okRes.filePath, { force: true })

    // Tampered payload fails SHA-256 check
    await assert.rejects(
      () =>
        installDesktopUpdate({
          dataDir: dir,
          skipSpawn: true,
          assetName: 'CatHub-1.0.6-windows-x64-setup.exe',
          downloadUrl:
            'https://github.com/1mn3s/CatHub/releases/download/v1.0.6/CatHub-1.0.6-windows-x64-setup.exe',
          checksumUrl:
            'https://github.com/1mn3s/CatHub/releases/download/v1.0.6/SHA256SUMS.txt',
          fetcher: async (url) => {
            if (String(url).endsWith('SHA256SUMS.txt')) {
              return new Response(sumsText, { status: 200 })
            }
            return new Response(Buffer.from('MZtampered-binary'), { status: 200 })
          }
        }),
      /SHA-256/
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('prerelease channel and recent releases use portal or private githubToken cleanly', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cathub-updates-private-'))
  try {
    // 1. Beta channel uses portal when configured
    saveUpdateConfig(
      { repo: '1mn3s/CatHub', portalUrl: 'https://cathub-downloads.vercel.app', channel: 'prerelease' },
      dir
    )
    const portalBeta = await checkForUpdates({
      dataDir: dir,
      platformHint: 'windows',
      currentVersion: '1.2.1',
      channel: 'prerelease',
      fetcher: async (url) => {
        assert.equal(String(url), 'https://cathub-downloads.vercel.app/api/latest?channel=prerelease')
        return new Response(
          JSON.stringify({
            latest: {
              version: '1.2.2-beta.1',
              tag: 'v1.2.2-beta.1',
              prerelease: true,
              assets: [
                {
                  name: 'CatHub-1.2.2-beta.1-windows-x64-setup.exe',
                  size: 50_000_000,
                  downloadUrl: 'https://cathub-downloads.vercel.app/download/windows?tag=v1.2.2-beta.1'
                }
              ]
            },
            releases: [
              {
                version: '1.2.2-beta.1',
                tag: 'v1.2.2-beta.1',
                prerelease: true,
                assets: [
                  {
                    name: 'CatHub-1.2.2-beta.1-windows-x64-setup.exe',
                    size: 50_000_000,
                    downloadUrl: 'https://cathub-downloads.vercel.app/download/windows?tag=v1.2.2-beta.1'
                  }
                ]
              }
            ]
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      }
    })
    assert.equal(portalBeta.ok, true)
    assert.equal(portalBeta.source, 'portal')
    assert.equal(portalBeta.updateAvailable, true)
    assert.equal(portalBeta.tag, 'v1.2.2-beta.1')

    // 2. Private repo with local githubToken authenticates API check, history & signed asset download
    const saved = saveUpdateConfig(
      { repo: '1mn3s/CatHub', portalUrl: '', githubToken: 'ghp_local_secret' },
      dir
    )
    assert.equal(toPublicUpdateConfig(saved).hasGithubToken, true)
    assert.equal('githubToken' in toPublicUpdateConfig(saved), false)

    const authHeaders: string[] = []
    const privateCheck = await checkForUpdates({
      dataDir: dir,
      platformHint: 'windows',
      currentVersion: '1.2.1',
      channel: 'prerelease',
      fetcher: async (url, init) => {
        const hdrs = (init?.headers || {}) as Record<string, string>
        authHeaders.push(hdrs.Authorization || '')
        assert.equal(String(url), 'https://api.github.com/repos/1mn3s/CatHub/releases?per_page=10')
        return new Response(
          JSON.stringify([
            {
              tag_name: 'v1.2.2',
              name: 'CatHub v1.2.2',
              draft: false,
              prerelease: false,
              assets: [
                {
                  name: 'CatHub-1.2.2-windows-x64-setup.exe',
                  size: 55_000_000,
                  url: 'https://api.github.com/repos/1mn3s/CatHub/releases/assets/12345',
                  browser_download_url:
                    'https://github.com/1mn3s/CatHub/releases/download/v1.2.2/CatHub-1.2.2-windows-x64-setup.exe'
                }
              ]
            }
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      }
    })
    assert.equal(privateCheck.ok, true)
    assert.equal(authHeaders[0], 'Bearer ghp_local_secret')
    assert.equal(
      privateCheck.recommendedAsset?.downloadUrl,
      'https://api.github.com/repos/1mn3s/CatHub/releases/assets/12345'
    )

    const fakeExe = Buffer.from('MZprivate-installer')
    const dlCalls: Array<{ url: string; auth?: string }> = []
    const installRes = await installDesktopUpdate({
      dataDir: dir,
      skipSpawn: true,
      assetName: 'CatHub-1.2.2-windows-x64-setup.exe',
      downloadUrl: privateCheck.recommendedAsset!.downloadUrl,
      fetcher: async (url, init) => {
        const hdrs = (init?.headers || {}) as Record<string, string>
        dlCalls.push({ url: String(url), auth: hdrs.Authorization })
        if (String(url).startsWith('https://api.github.com/')) {
          return new Response(null, {
            status: 302,
            headers: { location: 'https://objects.githubusercontent.com/signed-private.exe' }
          })
        }
        return new Response(fakeExe, { status: 200 })
      }
    })
    assert.equal(installRes.ok, true)
    assert.equal(dlCalls.length, 2)
    assert.equal(dlCalls[0].auth, 'Bearer ghp_local_secret')
    assert.equal(dlCalls[1].auth, undefined)
    rmSync(installRes.filePath, { force: true })

    const recent = await listRecentReleases({
      dataDir: dir,
      platformHint: 'windows',
      fetcher: async (_url, init) => {
        const hdrs = (init?.headers || {}) as Record<string, string>
        assert.equal(hdrs.Authorization, 'Bearer ghp_local_secret')
        return new Response(
          JSON.stringify([{ tag_name: 'v1.2.2', draft: false, prerelease: false, assets: [] }]),
          { status: 200 }
        )
      }
    })
    assert.equal(recent.length, 1)
    assert.equal(recent[0].tag, 'v1.2.2')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
