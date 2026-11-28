import React from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { AppearanceProvider } from './features/appearance/AppearanceContext'
import { applyAppearanceToDom, loadAppearance } from './features/appearance/appearance'
import './tokens.css'
import './styles.css'
import './clean.css'
import './enhancements.css'

applyAppearanceToDom(loadAppearance())

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AppearanceProvider>
      <App />
    </AppearanceProvider>
  </React.StrictMode>
)
