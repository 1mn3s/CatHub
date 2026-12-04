// @cathub/plugin-sdk — Ponte leve e segura entre plugins em iframe sandbox e o CatHub Core.
// Inclua este arquivo ou importe-o no seu plugin para usar `window.CatHub`.
(function initCatHubBridge() {
  let seq = 0
  const pending = new Map()
  const themeListeners = new Set()
  let initPayload = null
  let resolveReady
  const readyPromise = new Promise((r) => {
    resolveReady = r
  })

  function applyTheme(theme) {
    document.documentElement.dataset.theme = theme === 'dark' ? 'dark' : 'light'
    for (const fn of themeListeners) {
      try {
        fn(theme)
      } catch {}
    }
  }

  window.addEventListener('message', (event) => {
    const msg = event.data
    if (!msg || typeof msg !== 'object' || msg.channel !== 'cathub-plugin-v1') return

    if (msg.type === 'init') {
      initPayload = msg.payload
      if (initPayload && initPayload.theme) applyTheme(initPayload.theme)
      resolveReady(initPayload)
      return
    }
    if (msg.type === 'theme' && msg.payload) {
      applyTheme(msg.payload.theme)
      return
    }
    if (msg.type === 'response' && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id)
      pending.delete(msg.id)
      if (msg.error) reject(new Error(msg.error))
      else resolve(msg.result)
    }
  })

  function callHost(method, params) {
    return new Promise((resolve, reject) => {
      const id = `req_${++seq}_${Date.now()}`
      pending.set(id, { resolve, reject })
      window.parent.postMessage(
        { channel: 'cathub-plugin-v1', type: 'request', id, method, params },
        '*'
      )
      window.setTimeout(() => {
        if (pending.has(id)) {
          pending.delete(id)
          reject(new Error(`Timeout na chamada CatHub.${method}`))
        }
      }, 30000)
    })
  }

  window.CatHub = {
    ready: () => readyPromise,
    getInit: () => initPayload,
    onThemeChange: (cb) => {
      themeListeners.add(cb)
      return () => themeListeners.delete(cb)
    },
    notify: (text, tone = 'info') => callHost('notify', { text, tone }),
    createNote: (title, markdown) => callHost('createNote', { title, markdown }),
    createFlashcard: (front, back, deck = 'Plugins') =>
      callHost('createFlashcard', { front, back, deck }),
    indexKnowledgeForAI: ({ title, extractedText, description = '', kind = 'book' }) =>
      callHost('indexKnowledgeForAI', { title, extractedText, description, kind }),
    proxyFetch: ({ url, method = 'GET', headers = {}, body }) =>
      callHost('proxyFetch', { url, method, headers, body }),
    saveConfig: (patch) => callHost('saveConfig', { patch }),
    openPlugin: (pluginId, query, tab) => callHost('openPlugin', { pluginId, query, tab })
  }

  // Sinaliza ao host CatHub que o iframe está pronto para receber o contexto inicial.
  window.parent.postMessage({ channel: 'cathub-plugin-v1', type: 'handshake' }, '*')
})()
