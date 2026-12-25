import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// The fonts ship with the app (no font CDN, so it works offline in Docker): Plex Sans in
// the three weights the tokens use, and Plex Mono 400 for MRNs and codes. Latin only.
import '@fontsource/ibm-plex-sans/latin-400.css'
import '@fontsource/ibm-plex-sans/latin-500.css'
import '@fontsource/ibm-plex-sans/latin-600.css'
import '@fontsource/ibm-plex-mono/latin-400.css'
import './index.css'
import App from './App.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
