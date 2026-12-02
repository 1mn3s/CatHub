const REPO = '1mn3s/CatHub'
const AUTO_REFRESH_MS = 5 * 60 * 1000

let currentTag = null
let hasPortalServer = false
let loading = false

function detectOS() {
  const ua = navigator.userAgent.toLowerCase()
  if (ua.includes('android')) return 'android'
  if (ua.includes('windows')) return 'windows'
  if (ua.includes('linux')) return 'linux'
  return 'other'
}

function osLabel(os) {
  if (os === 'windows') return 'Windows'
  if (os === 'linux') return 'Linux'
  if (os === 'android') return 'Android'
  return 'seu sistema'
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

function fmtTime(iso) {
  if (!iso) return ''
  try {
    return new Intl.DateTimeFormat('pt-BR', { timeStyle: 'short' }).format(new Date(iso))
  } catch {
    return ''
  }
}

function classifyRawAsset(a) {
  const name = String(a?.name || '').trim()
  const downloadUrl = String(a?.browser_download_url || a?.downloadUrl || '').trim()
  if (!name || !downloadUrl) return null
  const n = name.toLowerCase()
  const base = { name, size: Number(a?.size || 0), downloadUrl }
  if (n.endsWith('.apk')) {
    return { ...base, platform: 'android', kind: 'android-apk', slug: 'android', label: 'Android (.apk)' }
  }
  if (n.endsWith('.aab')) {
    return { ...base, platform: 'android', kind: 'android-aab', slug: 'android-aab', label: 'Google Play (.aab)' }
  }
  if (n.endsWith('.exe')) {
    const portable = n.includes('portable')
    return {
      ...base,
      platform: 'windows',
      kind: portable ? 'windows-portable' : 'windows-setup',
      slug: portable ? 'windows-portable' : 'windows',
      label: portable ? 'Windows Portátil (.exe)' : 'Windows Instalador (.exe)'
    }
  }
  if (n.endsWith('.appimage')) {
    return { ...base, platform: 'linux', kind: 'linux-appimage', slug: 'linux', label: 'Linux AppImage (.AppImage)' }
  }
  if (n.endsWith('.deb')) {
    return { ...base, platform: 'linux', kind: 'linux-deb', slug: 'linux-deb', label: 'Linux Debian/Ubuntu (.deb)' }
  }
  if (n.endsWith('.rpm')) {
    return { ...base, platform: 'linux', kind: 'linux-rpm', slug: 'linux-rpm', label: 'Linux Fedora/openSUSE (.rpm)' }
  }
  if (n.endsWith('.pkg.tar.zst')) {
    return { ...base, platform: 'linux', kind: 'linux-arch', slug: 'linux-arch', label: 'Arch Linux / EndeavourOS (.pkg.tar.zst)' }
  }
  if (n === 'install-linux.sh') {
    return { ...base, platform: 'linux', kind: 'linux-installer', slug: 'install-linux', label: 'Instalador Linux (terminal)' }
  }
  if (n.includes('sha256')) {
    return { ...base, platform: 'all', kind: 'checksums', slug: 'checksums', label: 'SHA-256 Checksums' }
  }
  return null
}

function resolveDownloadHref(item) {
  // When served via Vercel portal, permanent /download/:slug URLs always resolve to the newest binary.
  if (hasPortalServer && item?.slug) return `/download/${item.slug}`
  return item?.downloadUrl || '#'
}

function renderList(el, items, emptyMsg) {
  el.textContent = ''
  if (!items.length) {
    const span = document.createElement('span')
    span.className = 'muted'
    span.textContent = emptyMsg
    el.appendChild(span)
    return
  }
  for (const item of items) {
    const a = document.createElement('a')
    a.className = 'dl-btn'
    a.href = resolveDownloadHref(item)
    a.setAttribute('download', item.name || '')
    a.rel = 'noopener noreferrer'

    const left = document.createElement('span')
    left.textContent = `⬇ ${item.label}`

    const right = document.createElement('small')
    right.textContent = fmtSize(item.size) || 'Download direto'

    a.appendChild(left)
    a.appendChild(right)
    el.appendChild(a)
  }
}

async function copyText(text, button, defaultLabel) {
  try {
    await navigator.clipboard.writeText(text)
    button.textContent = '✓ Copiado!'
    window.setTimeout(() => {
      button.textContent = defaultLabel
    }, 1800)
  } catch {
    window.prompt('Copie o endereço abaixo:', text)
  }
}

function renderPermalinks(latest) {
  const grid = document.getElementById('permalinks-grid')
  const section = document.getElementById('permalinks-section')
  if (!grid || !section) return
  grid.textContent = ''

  const origin = location.protocol.startsWith('http') ? location.origin : ''
  const entries = [
    { label: 'Automático (detecta o sistema)', slug: 'auto', fallback: latest?.assets?.[0]?.downloadUrl },
    { label: 'Windows Instalador (.exe)', slug: 'windows', fallback: latest?.assets?.find((a) => a.kind === 'windows-setup')?.downloadUrl },
    { label: 'Windows Portátil (.exe)', slug: 'windows-portable', fallback: latest?.assets?.find((a) => a.kind === 'windows-portable')?.downloadUrl },
    { label: 'Linux AppImage', slug: 'linux', fallback: latest?.assets?.find((a) => a.kind === 'linux-appimage')?.downloadUrl },
    { label: 'Arch Linux / EndeavourOS (.pkg.tar.zst)', slug: 'linux-arch', fallback: latest?.assets?.find((a) => a.kind === 'linux-arch')?.downloadUrl },
    { label: 'Linux Debian/Ubuntu (.deb)', slug: 'linux-deb', fallback: latest?.assets?.find((a) => a.kind === 'linux-deb')?.downloadUrl },
    { label: 'Linux Fedora/openSUSE (.rpm)', slug: 'linux-rpm', fallback: latest?.assets?.find((a) => a.kind === 'linux-rpm')?.downloadUrl },
    { label: 'Instalador Linux (terminal)', slug: 'install-linux', fallback: latest?.assets?.find((a) => a.kind === 'linux-installer')?.downloadUrl },
    { label: 'Android (.apk)', slug: 'android', fallback: latest?.assets?.find((a) => a.kind === 'android-apk')?.downloadUrl }
  ]

  for (const entry of entries) {
    const url = hasPortalServer && origin ? `${origin}/download/${entry.slug}` : entry.fallback || ''
    if (!url) continue

    const row = document.createElement('div')
    row.className = 'permalink-item'

    const meta = document.createElement('div')
    meta.className = 'permalink-meta'
    const strong = document.createElement('strong')
    strong.textContent = entry.label
    const code = document.createElement('code')
    code.textContent = hasPortalServer ? `/download/${entry.slug}` : url
    meta.appendChild(strong)
    meta.appendChild(code)

    const actions = document.createElement('div')
    actions.className = 'permalink-actions'

    const dl = document.createElement('a')
    dl.className = 'mini-btn primary'
    dl.href = hasPortalServer ? `/download/${entry.slug}` : url
    dl.textContent = 'Baixar'
    dl.rel = 'noopener noreferrer'

    const copyBtn = document.createElement('button')
    copyBtn.type = 'button'
    copyBtn.className = 'mini-btn'
    copyBtn.textContent = 'Copiar'
    copyBtn.onclick = () => void copyText(url, copyBtn, 'Copiar')

    actions.appendChild(dl)
    actions.appendChild(copyBtn)
    row.appendChild(meta)
    row.appendChild(actions)
    grid.appendChild(row)
  }

  section.hidden = grid.childElementCount === 0
}

async function fetchReleases(forceRefresh = false) {
  try {
    const qs = forceRefresh ? `?refresh=1&t=${Date.now()}` : ''
    const res = await fetch(`/api/latest${qs}`, { cache: 'no-store' })
    if (res.ok) {
      const data = await res.json()
      if (data && data.ok) {
        hasPortalServer = true
        return data
      }
    }
  } catch {
    // Fallback when opened locally without Vercel serverless runtime
  }

  hasPortalServer = false

  // Direct fallback 1: latest.json (immune to GitHub REST API rate limits)
  try {
    const manifestRes = await fetch(
      `https://github.com/${REPO}/releases/latest/download/latest.json`,
      { cache: 'no-store' }
    )
    if (manifestRes.ok) {
      const manifest = await manifestRes.json()
      if (manifest && (manifest.version || manifest.tag)) {
        const latest = {
          tag: manifest.tag || `v${manifest.version}`,
          version: String(manifest.version || manifest.tag || '').replace(/^v/i, ''),
          name: manifest.name || manifest.tag || `v${manifest.version}`,
          prerelease: Boolean(manifest.prerelease),
          publishedAt: manifest.publishedAt || null,
          notes: manifest.notes || '',
          releaseUrl: manifest.releaseUrl || `https://github.com/${REPO}/releases/latest`,
          assets: (manifest.assets || []).map(classifyRawAsset).filter(Boolean)
        }
        return { ok: true, fetchedAt: new Date().toISOString(), latest, releases: [latest] }
      }
    }
  } catch {
    // Continue to GitHub API fallback
  }

  // Direct fallback 2: GitHub Releases REST API
  const gh = await fetch(`https://api.github.com/repos/${REPO}/releases?per_page=8`, {
    cache: 'no-store'
  })
  if (!gh.ok) throw new Error(`HTTP ${gh.status}`)
  const list = await gh.json()
  const releases = (Array.isArray(list) ? list : [])
    .filter((r) => !r.draft)
    .map((rel) => ({
      tag: rel.tag_name,
      version: String(rel.tag_name || '').replace(/^v/i, ''),
      name: rel.name || rel.tag_name,
      prerelease: Boolean(rel.prerelease),
      publishedAt: rel.published_at,
      notes: rel.body || '',
      releaseUrl: rel.html_url,
      assets: (rel.assets || []).map(classifyRawAsset).filter(Boolean)
    }))
  return {
    ok: true,
    fetchedAt: new Date().toISOString(),
    latest: releases.find((r) => !r.prerelease) || releases[0] || null,
    releases
  }
}

async function syncPortal(forceRefresh = false) {
  if (loading) return
  loading = true

  const os = detectOS()
  const pill = document.getElementById('version-pill')
  const primaryAction = document.getElementById('primary-action')
  const detectedNote = document.getElementById('detected-note')
  const changelog = document.getElementById('changelog')
  const checksumsRow = document.getElementById('checksums-row')
  const refreshBtn = document.getElementById('refresh-btn')
  const footerNote = document.getElementById('sync-footer-note')

  if (refreshBtn) {
    refreshBtn.disabled = true
    refreshBtn.textContent = '↻ Verificando…'
  }

  const osCard = document.querySelector(`.card[data-platform="${os}"]`)
  if (osCard) osCard.classList.add('highlight')

  try {
    const data = await fetchReleases(forceRefresh)
    const latest = data.latest

    if (!latest) {
      pill.textContent = 'Aguardando primeira release pública'
      changelog.textContent =
        'Nenhuma tag publicada ainda em 1mn3s/CatHub. Assim que você criar uma tag (ex.: git tag v1.0.1 && git push origin v1.0.1), o GitHub Actions compilará e publicará Windows, Linux e Android automaticamente.'
      detectedNote.textContent =
        'Assim que a primeira release for publicada, os downloads diretos ficam ativos automaticamente.'
      renderPermalinks(null)
      return
    }

    const upgradedLive = currentTag && currentTag !== latest.tag
    currentTag = latest.tag

    pill.textContent = `${upgradedLive ? 'Nova versão detectada: ' : 'Versão mais recente: '}${latest.tag}${
      latest.prerelease ? ' (pré-lançamento)' : ''
    }${latest.publishedAt ? ` · ${fmtDate(latest.publishedAt)}` : ''}`

    const win = latest.assets.filter((a) => a.platform === 'windows')
    const linux = latest.assets.filter((a) => a.platform === 'linux')
    const android = latest.assets.filter((a) => a.platform === 'android' && a.kind === 'android-apk')
    const checksums = latest.assets.find((a) => a.kind === 'checksums')

    renderList(
      document.getElementById('win-downloads'),
      win,
      'Instalador Windows não anexado nesta release.'
    )
    renderList(
      document.getElementById('linux-downloads'),
      linux,
      'Pacote Linux não anexado nesta release.'
    )
    renderList(
      document.getElementById('android-downloads'),
      android,
      'APK Android não anexado nesta release.'
    )

    let recommended = null
    if (os === 'windows') recommended = win.find((a) => a.kind === 'windows-setup') || win[0]
    else if (os === 'linux') recommended = linux.find((a) => a.kind === 'linux-appimage') || linux[0]
    else if (os === 'android') recommended = android[0]
    else recommended = win[0] || linux[0] || android[0] || null

    primaryAction.textContent = ''
    if (recommended) {
      const mainDl = document.createElement('a')
      mainDl.className = 'primary-btn'
      mainDl.href = resolveDownloadHref(recommended)
      mainDl.setAttribute('download', recommended.name || '')
      mainDl.rel = 'noopener noreferrer'
      mainDl.textContent = `⬇ Baixar direto para ${osLabel(os)} (${latest.tag})`

      const notesLink = document.createElement('a')
      notesLink.className = 'ghost-btn'
      notesLink.href = latest.releaseUrl || `https://github.com/${REPO}/releases/latest`
      notesLink.target = '_blank'
      notesLink.rel = 'noopener noreferrer'
      notesLink.textContent = 'Notas completas ↗'

      primaryAction.appendChild(mainDl)
      primaryAction.appendChild(notesLink)

      detectedNote.textContent = `Download direto automático pronto: ${recommended.name}${
        recommended.size ? ` (${fmtSize(recommended.size)})` : ''
      }`
    }

    changelog.textContent = latest.notes?.trim() || 'Sem notas adicionais para esta release.'

    checksumsRow.textContent = ''
    if (checksums) {
      const a = document.createElement('a')
      a.className = 'ghost-btn'
      a.href = resolveDownloadHref(checksums)
      a.setAttribute('download', checksums.name || 'SHA256SUMS.txt')
      a.rel = 'noopener noreferrer'
      a.textContent = '🔐 Baixar SHA256SUMS.txt'
      checksumsRow.appendChild(a)
    }

    renderPermalinks(latest)

    const others = (data.releases || []).filter((r) => r.tag !== latest.tag)
    const historySection = document.getElementById('history-section')
    const historyList = document.getElementById('history-list')
    if (others.length) {
      historySection.hidden = false
      historyList.textContent = ''
      for (const rel of others) {
        const li = document.createElement('li')
        const info = document.createElement('span')
        const strong = document.createElement('strong')
        strong.textContent = rel.tag
        info.appendChild(strong)
        if (rel.publishedAt) {
          info.appendChild(document.createTextNode(` · ${fmtDate(rel.publishedAt)}`))
        }

        const link = document.createElement('a')
        link.href = rel.releaseUrl || `https://github.com/${REPO}/releases/tag/${encodeURIComponent(rel.tag)}`
        link.target = '_blank'
        link.rel = 'noopener noreferrer'
        link.textContent = 'Ver downloads ↗'

        li.appendChild(info)
        li.appendChild(link)
        historyList.appendChild(li)
      }
    } else {
      historySection.hidden = true
    }

    if (footerNote) {
      const time = fmtTime(data.fetchedAt || new Date().toISOString())
      footerNote.textContent = `CatHub · Sincronizado automaticamente${time ? ` às ${time}` : ''} (${latest.tag})`
    }
  } catch {
    pill.textContent = 'CatHub · Downloads Diretos'
    detectedNote.textContent =
      'Não foi possível ler os metadados agora — os links diretos continuam disponíveis.'
    changelog.textContent =
      'Não foi possível carregar as notas automaticamente agora. Clique em "Atualizar" ou baixe diretamente pelos botões acima.'
  } finally {
    loading = false
    if (refreshBtn) {
      refreshBtn.disabled = false
      refreshBtn.textContent = '↻ Atualizar'
    }
  }
}

document.getElementById('refresh-btn')?.addEventListener('click', () => {
  void syncPortal(true)
})

document.getElementById('copy-portal-url-btn')?.addEventListener('click', (event) => {
  const btn = event.currentTarget
  const portalUrl = location.origin && location.protocol.startsWith('http')
    ? location.origin
    : `https://github.com/${REPO}/releases`
  void copyText(portalUrl, btn, '📋 Copiar URL deste portal para o app')
})

// Automatic background sync every 5 min and whenever user returns to this tab
window.setInterval(() => {
  if (document.visibilityState === 'visible') {
    void syncPortal(false)
  }
}, AUTO_REFRESH_MS)

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    void syncPortal(false)
  }
})

void syncPortal(false)
