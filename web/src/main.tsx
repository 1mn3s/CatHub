import React from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { AppearanceProvider } from './features/appearance/AppearanceContext'
import { applyAppearanceToDom, loadAppearance } from './features/appearance/appearance'
import { AppErrorBoundary } from './components/AppErrorBoundary'
import { installGlobalClientLogger } from './diagnostics/clientLogger'
import './tokens.css'
import './styles.css'
import './clean.css'
import './enhancements.css'
import './hub-plugins.css'
import './ux.css'
import './polish.css'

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
