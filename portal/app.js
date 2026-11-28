const REPO = '1mn3s/Catstudy'

function detectOS() {
  const ua = navigator.userAgent.toLowerCase()
  if (ua.includes('android')) return 'android'
  if (ua.includes('windows')) return 'windows'
  if (ua.includes('linux')) return 'linux'
  return 'other'
}

function fmtSize(bytes) {
  if (!bytes || bytes <= 0) return ''
  const mb = bytes / (1024 * 1024)
  return mb >= 1 ? `${mb.toFixed(1)} MB` : `${Math.round(bytes / 1024)} KB`
}

function fmtDate(iso) {
  if (!iso) return ''
  try {
    return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'medium' }).format(new Date(iso))
  } catch {
    return iso
  }
}

function renderList(el, items, emptyMsg) {
  if (!items.length) {
    el.innerHTML = `<span class="muted">${emptyMsg}</span>`
    return
  }
  el.innerHTML = ''
  for (const item of items) {
    const a = document.createElement('a')
    a.className = 'dl-btn'
    a.href = item.downloadUrl
    a.rel = 'noopener noreferrer'
    a.innerHTML = `<span>⬇ ${item.label}</span><small>${fmtSize(item.size)}</small>`
    el.appendChild(a)
  }
}

async function fetchReleases() {
  try {
    const res = await fetch('/api/latest')
    if (res.ok) {
      const data = await res.json()
      if (data && data.ok) return data
    }
  } catch {
    // Fallback when opened locally without Vercel runtime
  }
  const gh = await fetch(`https://api.github.com/repos/${REPO}/releases?per_page=8`)
  if (!gh.ok) throw new Error(`HTTP ${gh.status}`)
  const list = await gh.json()
  const releases = list
    .filter((r) => !r.draft)
    .map((rel) => ({
      tag: rel.tag_name,
      version: String(rel.tag_name || '').replace(/^v/i, ''),
      name: rel.name || rel.tag_name,
      prerelease: Boolean(rel.prerelease),
      publishedAt: rel.published_at,
      notes: rel.body || '',
      releaseUrl: rel.html_url,
      assets: (rel.assets || [])
        .map((a) => {
          const n = String(a.name || '').toLowerCase()
          const base = { name: a.name, size: a.size, downloadUrl: a.browser_download_url }
          if (n.endsWith('.apk')) return { ...base, platform: 'android', kind: 'android-apk', label: 'Android (.apk)' }
          if (n.endsWith('.exe')) {
            const p = n.includes('portable')
            return {
              ...base,
              platform: 'windows',
              kind: p ? 'windows-portable' : 'windows-setup',
              label: p ? 'Windows Portátil (.exe)' : 'Windows Instalador (.exe)'
            }
          }
          if (n.endsWith('.appimage')) return { ...base, platform: 'linux', kind: 'linux-appimage', label: 'Linux AppImage (.AppImage)' }
          if (n.endsWith('.deb')) return { ...base, platform: 'linux', kind: 'linux-deb', label: 'Linux Debian/Ubuntu (.deb)' }
          if (n.includes('sha256')) return { ...base, platform: 'all', kind: 'checksums', label: 'SHA-256 Checksums' }
          return null
        })
        .filter(Boolean)
    }))
  return {
    ok: true,
    latest: releases.find((r) => !r.prerelease) || releases[0] || null,
    releases
  }
}

async function init() {
  const os = detectOS()
  const pill = document.getElementById('version-pill')
  const primaryAction = document.getElementById('primary-action')
  const detectedNote = document.getElementById('detected-note')
  const changelog = document.getElementById('changelog')
  const checksumsRow = document.getElementById('checksums-row')

  const osCard = document.querySelector(`.card[data-platform="${os}"]`)
  if (osCard) osCard.classList.add('highlight')

  try {
    const data = await fetchReleases()
    const latest = data.latest

    if (!latest) {
      pill.textContent = 'Aguardando primeira release pública'
      changelog.textContent =
        'Nenhuma tag publicada ainda em 1mn3s/Catstudy. Assim que você criar uma tag (ex.: git tag v2.1.0 && git push origin v2.1.0), o GitHub Actions compilará e publicará Windows, Linux e Android automaticamente.'
      return
    }

    pill.textContent = `Versão mais recente: ${latest.tag}${
      latest.prerelease ? ' (pré-lançamento)' : ''
    }${latest.publishedAt ? ` · ${fmtDate(latest.publishedAt)}` : ''}`

    const win = latest.assets.filter((a) => a.platform === 'windows')
    const linux = latest.assets.filter((a) => a.platform === 'linux')
    const android = latest.assets.filter((a) => a.platform === 'android' && a.kind === 'android-apk')
    const checksums = latest.assets.find((a) => a.kind === 'checksums')

    renderList(document.getElementById('win-downloads'), win, 'Instalador Windows não anexado nesta release.')
    renderList(document.getElementById('linux-downloads'), linux, 'Pacote Linux não anexado nesta release.')
    renderList(document.getElementById('android-downloads'), android, 'APK Android não anexado nesta release.')

    let recommended = null
    if (os === 'windows') recommended = win.find((a) => a.kind === 'windows-setup') || win[0]
    else if (os === 'linux') recommended = linux.find((a) => a.kind === 'linux-appimage') || linux[0]
    else if (os === 'android') recommended = android[0]

    if (recommended) {
      primaryAction.innerHTML = `
        <a class="primary-btn" href="${recommended.downloadUrl}" rel="noopener noreferrer">
          ⬇ Baixar para ${os === 'windows' ? 'Windows' : os === 'linux' ? 'Linux' : 'Android'} (${latest.tag})
        </a>
        <a class="ghost-btn" href="${latest.releaseUrl}" target="_blank" rel="noopener noreferrer">
          Notas completas
        </a>
      `
      detectedNote.textContent = `Sistema detectado automaticamente: ${recommended.name} (${fmtSize(
        recommended.size
      )})`
    }

    changelog.textContent = latest.notes?.trim() || 'Sem notas adicionais para esta release.'

    if (checksums) {
      checksumsRow.innerHTML = `<a class="ghost-btn" href="${checksums.downloadUrl}" rel="noopener noreferrer">🔐 Baixar SHA256SUMS.txt</a>`
    }

    const others = (data.releases || []).slice(1)
    if (others.length) {
      const historySection = document.getElementById('history-section')
      const historyList = document.getElementById('history-list')
      historySection.hidden = false
      historyList.innerHTML = others
        .map(
          (r) =>
            `<li><span><strong>${r.tag}</strong> · ${fmtDate(r.publishedAt)}</span><a href="${
              r.releaseUrl
            }" target="_blank" rel="noopener noreferrer">Ver downloads ↗</a></li>`
        )
        .join('')
    }
  } catch {
    pill.textContent = 'CatHub · Releases no GitHub'
    changelog.textContent =
      'Não foi possível carregar automaticamente agora. Clique em "Ver no GitHub Releases" no topo para baixar diretamente.'
  }
}

void init()
