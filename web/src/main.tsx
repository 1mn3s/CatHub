import { OfflineVaultGate } from './features/security/OfflineVaultGate'
import React from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { AppearanceProvider } from './features/appearance/AppearanceContext'
import { applyAppearanceToDom, loadAppearance } from './features/appearance/appearance'
import { AppErrorBoundary } from './components/AppErrorBoundary'
import { installGlobalClientLogger } from './diagnostics/clientLogger'
import './styles/index.css'
import './styles/organic.css'

installGlobalClientLogger()
applyAppearanceToDom(loadAppearance())

// Auto-reload once when a stale bundle chunk fails to load after an app update/rebuild.
window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault()
  const key = 'cathub_chunk_reload_at'
  const last = Number(sessionStorage.getItem(key) || '0')
  if (Date.now() - last > 15_000) {
    sessionStorage.setItem(key, String(Date.now()))
    window.location.reload()
  }
})

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AppErrorBoundary>
      <OfflineVaultGate><AppearanceProvider>
        <App />
      </AppearanceProvider></OfflineVaultGate>
    </AppErrorBoundary>
  </React.StrictMode>
)
