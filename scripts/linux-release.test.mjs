import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'

const root = resolve(import.meta.dirname, '..')
const bash = process.platform === 'win32' ? 'C:/Program Files/Git/bin/bash.exe' : 'bash'
const posix = path => path.replaceAll('\\', '/').replace(/^([A-Za-z]):/, (_, drive) => `/${drive.toLowerCase()}`)

test('desktop PNG icons have the RGBA channel required by Tauri', () => {
  for (const [name, size] of [['32x32.png', 32], ['128x128.png', 128], ['128x128@2x.png', 256], ['icon.png', 256]]) {
    const png = readFileSync(join(root, 'src-tauri/icons', name))
    assert.equal(png[25], 6, `${name} must have PNG color type 6 (RGBA)`)
    assert.equal(png.readUInt32BE(16), size)
    assert.equal(png.readUInt32BE(20), size)
  }
})

test('Arch packaging pins the exact Debian payload hash and release version', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cathub-arch-'))
  try {
    const input = join(dir, 'release.deb')
    writeFileSync(input, 'test-payload')
    const out = join(dir, 'output')
    const result = spawnSync(process.execPath, ['scripts/prepare-arch-package.mjs', input, out], { cwd: root, encoding: 'utf8' })
    assert.equal(result.status, 0, result.stderr)
    const version = JSON.parse(readFileSync(join(root, 'package.json'))).version
    const recipe = readFileSync(join(out, 'PKGBUILD'), 'utf8')
    assert.ok(recipe.includes(`pkgver=${version}`))
    assert.ok(recipe.includes(createHash('sha256').update('test-payload').digest('hex')))
    assert.equal(readFileSync(join(out, `CatHub-${version}-linux-amd64.deb`), 'utf8'), 'test-payload')
    assert.ok(!recipe.includes('@VERSION@'))
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('Linux installer pins one tag, checks integrity and invokes pacman only for valid packages', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cathub-installer-'))
  try {
    const asset = 'CatHub-1.0.1-archlinux-x86_64.pkg.tar.zst'
    writeFileSync(join(dir, asset), 'test-package')
    const hash = createHash('sha256').update('test-package').digest('hex')
    writeFileSync(join(dir, 'SHA256SUMS.txt'), `${hash}  ${asset}\n`)
    const envFile = join(dir, 'env.sh')
    writeFileSync(envFile, `
uname() { if [[ $1 == -s ]]; then echo Linux; else echo x86_64; fi; }
gh() {
  printf '%s\\n' "$*" >> "$FIXTURES/gh.log"
  if [[ $1 == release && $2 == view ]]; then echo v1.0.1; return; fi
  if [[ $1 == release && $2 == download ]]; then
    [[ $3 == v1.0.1 ]] || return 1
    local destination=''
    while (($#)); do if [[ $1 == --dir ]]; then destination=$2; break; fi; shift; done
    cp "$FIXTURES/${asset}" "$FIXTURES/SHA256SUMS.txt" "$destination/"
    return
  fi
  return 1
}
sudo() { printf '%s\\n' "$*" > "$FIXTURES/install.log"; }
`)
    const run = () => spawnSync(bash, [posix(join(root, 'scripts/install-linux.sh')), '--arch'], {
      encoding: 'utf8', env: { ...process.env, BASH_ENV: posix(envFile), FIXTURES: posix(dir) }
    })
    let result = run()
    assert.equal(result.status, 0, result.stderr)
    assert.match(readFileSync(join(dir, 'install.log'), 'utf8'), /^pacman -U -- /)
    assert.match(readFileSync(join(dir, 'gh.log'), 'utf8'), /release download v1\.0\.1/)
    rmSync(join(dir, 'install.log'))
    writeFileSync(join(dir, asset), 'tampered-package')
    result = run()
    assert.notEqual(result.status, 0)
    assert.equal(existsSync(join(dir, 'install.log')), false, 'must not install a corrupted download')
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('Linux installer auto-detects EndeavourOS as Arch and supports --rpm', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cathub-eos-'))
  try {
    const archAsset = 'CatHub-1.2.1-archlinux-x86_64.pkg.tar.zst'
    const rpmAsset = 'CatHub-1.2.1-linux-x86_64.rpm'
    writeFileSync(join(dir, archAsset), 'arch-package')
    writeFileSync(join(dir, rpmAsset), 'rpm-package')
    const archHash = createHash('sha256').update('arch-package').digest('hex')
    const rpmHash = createHash('sha256').update('rpm-package').digest('hex')
    writeFileSync(join(dir, 'SHA256SUMS.txt'), `${archHash}  ${archAsset}\n${rpmHash}  ${rpmAsset}\n`)
    const osRelease = join(dir, 'os-release')
    writeFileSync(osRelease, 'NAME="EndeavourOS"\nID="endeavouros"\nID_LIKE="arch"\n')
    const envFile = join(dir, 'env.sh')
    writeFileSync(envFile, `
uname() { if [[ $1 == -s ]]; then echo Linux; else echo x86_64; fi; }
dnf() { return 0; }
gh() {
  if [[ $1 == release && $2 == view ]]; then echo v1.2.1; return; fi
  if [[ $1 == release && $2 == download ]]; then
    local destination=''
    while (($#)); do if [[ $1 == --dir ]]; then destination=$2; break; fi; shift; done
    cp "$FIXTURES/${archAsset}" "$FIXTURES/${rpmAsset}" "$FIXTURES/SHA256SUMS.txt" "$destination/"
    return
  fi
  return 1
}
sudo() { printf '%s\\n' "$*" > "$FIXTURES/install.log"; }
`)
    let result = spawnSync(bash, [posix(join(root, 'scripts/install-linux.sh'))], {
      encoding: 'utf8',
      env: { ...process.env, BASH_ENV: posix(envFile), FIXTURES: posix(dir), CATHUB_OS_RELEASE: posix(osRelease) }
    })
    assert.equal(result.status, 0, result.stderr)
    assert.match(readFileSync(join(dir, 'install.log'), 'utf8'), /^pacman -U -- .*CatHub-1\.2\.1-archlinux-x86_64\.pkg\.tar\.zst/)

    rmSync(join(dir, 'install.log'))
    result = spawnSync(bash, [posix(join(root, 'scripts/install-linux.sh')), '--rpm'], {
      encoding: 'utf8',
      env: { ...process.env, BASH_ENV: posix(envFile), FIXTURES: posix(dir) }
    })
    assert.equal(result.status, 0, result.stderr)
    assert.match(readFileSync(join(dir, 'install.log'), 'utf8'), /^(dnf install -y|zypper install -y --allow-unsigned-rpm|rpm -Uvh) -- .*CatHub-1\.2\.1-linux-x86_64\.rpm/)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('Linux desktop packaging and smoke script preserve sandbox and avoid Electron/Chromium flags', () => {
  const pkgbuild = readFileSync(join(root, 'packaging/arch/PKGBUILD.in'), 'utf8')
  const smoke = readFileSync(join(root, 'scripts/verify-linux-desktop.sh'), 'utf8')
  const tauriConf = readFileSync(join(root, 'src-tauri/tauri.conf.json'), 'utf8')

  // Never permanently disable WebKitGTK sandbox in packaging or Tauri config
  assert.doesNotMatch(pkgbuild, /WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS/)
  assert.doesNotMatch(tauriConf, /WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS/)

  // Smoke script must not unconditionally export sandbox disabling
  assert.doesNotMatch(smoke, /^export WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS=1/m)

  // Never adopt Electron or Chromium flags
  for (const content of [pkgbuild, smoke, tauriConf]) {
    assert.doesNotMatch(content, /--ozone-platform|--enable-features=UseOzonePlatform|--disable-gpu-sandbox|ELECTRON_OZONE_PLATFORM_HINT/i)
  }

  // Arch package exposes opt-in reversible graphics actions without hard-requiring xdotool on Wayland
  assert.match(pkgbuild, /optdepends=\([\s\S]*xdotool/)
  assert.match(pkgbuild, /--graphics-mode=shm/)
  assert.match(pkgbuild, /--graphics-mode=no-dmabuf/)
  assert.match(pkgbuild, /--graphics-mode=xwayland/)
})
