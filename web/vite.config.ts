import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { BRAND } from '../shared/brand.ts'

const api = 'http://localhost:8787'
export default defineConfig({
  root: import.meta.dirname,
  plugins: [react(), {
    name: 'brand',
    transformIndexHtml: h => h.replaceAll('%BRAND%', BRAND.name).replaceAll('%GOLD%', BRAND.gold).replaceAll('%TAGLINE%', `${BRAND.tagline}, delivered across ${BRAND.city}.`),
  }],
  build: { outDir: '../dist', emptyOutDir: true, target: 'es2022' },
  server: { port: 5173, strictPort: true, proxy: Object.fromEntries(['/api', '/webhooks', '/sandbox', '/uploads', '/manifest.webmanifest'].map(p => [p, { target: api }])) },
})
