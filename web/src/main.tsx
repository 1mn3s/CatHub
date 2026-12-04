import React from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { AppearanceProvider } from './features/appearance/AppearanceContext'
import { applyAppearanceToDom, loadAppearance } from './features/appearance/appearance'
import { AppErrorBoundary } from './components/AppErrorBoundary'
import { installGlobalClientLogger } from './diagnostics/clientLogger'
import './styles/index.css'

installGlobalClientLogger()
applyAppearanceToDom(loadAppearance())

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AppErrorBoundary>
      <AppearanceProvider>
        <App />
      </AppearanceProvider>
    </AppErrorBoundary>
  </React.StrictMode>
)
