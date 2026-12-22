// @cathub/plugin-sdk — Ponte v2 segura entre plugins em iframe sandbox e o CatHub Core.
(function initCatHubBridge() {
  let seq = 0
  const pending = new Map()
  const themeListeners = new Set()
  const audioRecListeners = new Set()
  const audioPlayListeners = new Set()
  let lastAudioRec = null
  let lastAudioPlay = null
  let initPayload = null
  let resolveReady
  const readyPromise = new Promise((r) => {
    resolveReady = r
  })

  function applyTheme(theme, cssVars) {
    document.documentElement.dataset.theme = theme === 'dark' ? 'dark' : 'light'
    if (cssVars && typeof cssVars === 'object') {
      const root = document.documentElement.style
      for (const [k, v] of Object.entries(cssVars)) {
        if (typeof k === 'string' && k.startsWith('--') && typeof v === 'string') {
          root.setProperty(k, v)
        }
      }
    }
    for (const fn of themeListeners) {
      try {
        fn(theme, cssVars || {})
      } catch {}
    }
  }

  function reportHeight() {
    try {
      const h = Math.max(
        document.documentElement.scrollHeight || 0,
        document.body ? document.body.scrollHeight : 0,
        460
      )
      window.parent.postMessage(
        { channel: 'cathub-plugin-v1', type: 'resize', height: Math.min(h + 24, 4800) },
        '*'
      )
    } catch {}
  }

  window.addEventListener('message', (event) => {
    const msg = event.data
    if (!msg || typeof msg !== 'object' || msg.channel !== 'cathub-plugin-v1') return

    if (msg.type === 'init') {
      initPayload = msg.payload
      if (initPayload && initPayload.theme) {
        applyTheme(initPayload.theme, initPayload.cssVars)
      }
      resolveReady(initPayload)
      window.setTimeout(reportHeight, 60)
      return
    }
    if (msg.type === 'context' && msg.payload) {
      initPayload = msg.payload
      if (initPayload.theme) applyTheme(initPayload.theme, initPayload.cssVars)
      window.setTimeout(reportHeight, 60)
      return
    }
    if (msg.type === 'theme' && msg.payload) {
      applyTheme(msg.payload.theme, msg.payload.cssVars)
      return
    }
    if (msg.type === 'audioRecordingState' && msg.payload) {
      lastAudioRec = msg.payload
      for (const fn of audioRecListeners) {
        try { fn(msg.payload) } catch {}
      }
      return
    }
    if (msg.type === 'audioPlaybackState' && msg.payload) {
      lastAudioPlay = msg.payload
      for (const fn of audioPlayListeners) {
        try { fn(msg.payload) } catch {}
      }
      return
    }
    if (msg.type === 'response' && pending.has(msg.id)) {
      const { resolve, reject, timerId } = pending.get(msg.id)
      pending.delete(msg.id)
      if (timerId) window.clearTimeout(timerId)
      if (msg.error) reject(new Error(msg.error))
      else resolve(msg.result)
    }
  })

  function callHost(method, params, timeoutMs) {
    return new Promise((resolve, reject) => {
      const id = `req_${++seq}_${Date.now()}`
      const timerId = window.setTimeout(() => {
        if (pending.has(id)) {
          pending.delete(id)
          reject(new Error(`Timeout na chamada CatHub.${method}`))
        }
      }, timeoutMs || 30000)
      pending.set(id, { resolve, reject, timerId })
      window.parent.postMessage(
        { channel: 'cathub-plugin-v1', type: 'request', id, method, params },
        '*'
      )
    })
  }

  async function fileToBase64(file) {
    const buf = await file.arrayBuffer()
    const bytes = new Uint8Array(buf)
    let bin = ''
    for (let i = 0; i < bytes.length; i += 8192) {
      bin += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + 8192)))
    }
    return btoa(bin)
  }

  window.addEventListener('DOMContentLoaded', () => {
    reportHeight()
    if (typeof ResizeObserver === 'function' && document.body) {
      let timer = 0
      const ro = new ResizeObserver(() => {
        window.clearTimeout(timer)
        timer = window.setTimeout(reportHeight, 80)
      })
      ro.observe(document.body)
    }
  })

  window.CatHub = {
    ready: () => readyPromise,
    getInit: () => initPayload,
    onThemeChange: (cb) => {
      themeListeners.add(cb)
      return () => themeListeners.delete(cb)
    },
    notify: (text, tone = 'info') => callHost('notify', { text, tone }),
    createNote: (title, markdown) => callHost('createNote', { title, markdown }),
    listNotes: (query = '') => callHost('listNotes', { query }),
    readNote: (id) => callHost('readNote', { id }),
    createFlashcard: (front, back, deck = 'Plugins') =>
      callHost('createFlashcard', { front, back, deck }),
    indexKnowledgeForAI: ({ title, extractedText, description = '', kind = 'book' }) =>
      callHost('indexKnowledgeForAI', { title, extractedText, description, kind }),
    proxyFetch: ({ url, method = 'GET', headers = {}, body }) =>
      callHost('proxyFetch', { url, method, headers, body }),
    runtimeRequest: (path, method = 'GET', body) =>
      callHost(
        'runtimeRequest',
        { path, method, body },
        typeof path === 'string' && path.startsWith('/plugin-runtime/video/download')
          ? 600000
          : typeof path === 'string' && path.startsWith('/plugin-runtime/chess/')
            ? 90000
            : 30000
      ),
    getCapabilities: () => callHost('getCapabilities', {}),
    loadInstalledResourceText: (resourceId) =>
      callHost('loadInstalledResourceText', { resourceId }),
    uploadAttachment: async (file) => {
      const base64 = await fileToBase64(file)
      return callHost('uploadAttachment', {
        name: file.name || 'attachment.png',
        type: file.type || 'application/octet-stream',
        base64
      })
    },
    openNote: (pageId) => callHost('openNote', { pageId }),
    insertVideoInNote: (pageId, video) => callHost('insertVideoInNote', { pageId, video }),
    createNoteWithVideo: (title, video) => callHost('createNoteWithVideo', { title, video }),
    uploadVideoAsset: async (file, title) => {
      // Pass the File/Blob directly via structured clone (zero Base64 RAM amplification).
      return callHost(
        'uploadVideoAsset',
        {
          file,
          name: file.name || 'video.mp4',
          type: file.type || 'video/mp4',
          title: title || ''
        },
        600000
      )
    },
    openResourceManager: () => callHost('openResourceManager', {}),
    setActiveTab: (tab) => callHost('setActiveTab', { tab }),
    saveConfig: (patch) => callHost('saveConfig', { patch }),
    openPlugin: (pluginId, query, tab) => callHost('openPlugin', { pluginId, query, tab }),
    startAudioRecording: () => callHost('startAudioRecording', {}),
    stopAudioRecording: async () => {
      const res = await callHost('stopAudioRecording', {})
      const bin = atob(String(res.base64 || ''))
      const bytes = new Uint8Array(bin.length)
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
      return new Blob([bytes], { type: res.mimeType || 'audio/webm' })
    },
    onAudioRecordingChange: (cb) => {
      audioRecListeners.add(cb)
      if (lastAudioRec) {
        try { cb(lastAudioRec) } catch {}
      }
      return () => audioRecListeners.delete(cb)
    },
    onAudioPlaybackChange: (cb) => {
      audioPlayListeners.add(cb)
      if (lastAudioPlay) {
        try { cb(lastAudioPlay) } catch {}
      }
      return () => audioPlayListeners.delete(cb)
    },
    audioListDevices: () => callHost('audioListDevices', {}),
    audioRequestMicPermission: () => callHost('audioRequestMicPermission', {}),
    audioStartSession: (params) => callHost('audioStartSession', params, 45000),
    audioPauseSession: () => callHost('audioPauseSession', {}),
    audioResumeSession: () => callHost('audioResumeSession', {}),
    audioStopSession: (title) => callHost('audioStopSession', { title }, 120000),
    audioSetVolumes: (micVolume, systemVolume) => callHost('audioSetVolumes', { micVolume, systemVolume }),
    audioAddLiveMarker: (label) => callHost('audioAddLiveMarker', { label }),
    audioGetRecordingState: () => callHost('audioGetRecordingState', {}),
    audioPlay: (recordingId, title, startSec, durationSec) =>
      callHost('audioPlay', { recordingId, title, startSec, durationSec }),
    audioPause: () => callHost('audioPause', {}),
    audioSeek: (timeSec) => callHost('audioSeek', { timeSec }),
    audioSetRate: (rate) => callHost('audioSetRate', { rate }),
    audioStopPlayback: () => callHost('audioStopPlayback', {}),
    audioGetPlaybackState: () => callHost('audioGetPlaybackState', {}),
    audioImportFile: (file, title) =>
      callHost('audioImportFile', { file, name: file.name || 'audio.opus', type: file.type || 'audio/ogg', title: title || '' }, 600000),
    audioImportModel: (file, label) =>
      callHost('audioImportModel', { file, name: file.name || 'ggml-model.bin', label: label || '' }, 600000),
    audioDownloadRecording: (recordingId, fileName) =>
      callHost('audioDownloadRecording', { recordingId, fileName }),
    reportHeight
  }

  window.parent.postMessage({ channel: 'cathub-plugin-v1', type: 'handshake' }, '*')
})()
