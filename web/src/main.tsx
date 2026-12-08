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

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AppErrorBoundary>
      <OfflineVaultGate><AppearanceProvider>
        <App />
      </AppearanceProvider></OfflineVaultGate>
    </AppErrorBoundary>
  </React.StrictMode>
)
