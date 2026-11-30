import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import '@fontsource-variable/bricolage-grotesque'
import '@fontsource-variable/figtree'
import './styles.css'
import { AppProvider } from './lib/state.tsx'
import { App } from './App.tsx'
import { registerWorker } from './lib/pwa.ts'

createRoot(document.getElementById('root')!).render(<BrowserRouter><AppProvider><App /></AppProvider></BrowserRouter>)
registerWorker()
