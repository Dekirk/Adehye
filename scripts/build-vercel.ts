// Produces .vercel/output (Vercel Build Output API v3): static app + one server function.
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { build } from 'vite'
import { securityHeaders } from '../server/headers.ts'

const out = '.vercel/output', fn = out + '/functions/index.func'
rmSync(out, { recursive: true, force: true })
await build({ configFile: 'web/vite.config.ts' })
await build({
  configFile: false, logLevel: 'warn', publicDir: false,
  // The local-only database is never used on Vercel, so it is left out of the bundle.
  ssr: { noExternal: true, external: ['@electric-sql/pglite', 'pg-native'] },
  build: { ssr: 'server/vercel.ts', outDir: fn, emptyOutDir: true, target: 'node24', rollupOptions: { output: { entryFileNames: 'index.mjs', codeSplitting: false } } },
} as any)
mkdirSync(out + '/static', { recursive: true })
cpSync('dist', out + '/static', { recursive: true })
writeFileSync(fn + '/package.json', '{"type":"module"}')
writeFileSync(fn + '/.vc-config.json', JSON.stringify({ runtime: 'nodejs24.x', handler: 'index.mjs', launcherType: 'Nodejs', shouldAddHelpers: false, supportsResponseStreaming: true, maxDuration: 30, regions: [process.env.FUNCTION_REGION || 'lhr1'] }))
const server = '^/(api|webhooks|sandbox|healthz|manifest\\.webmanifest)(/.*)?$'
writeFileSync(out + '/config.json', JSON.stringify({
  version: 3,
  routes: [
    { src: '/(.*)', headers: securityHeaders(), continue: true },
    { src: '/assets/(.*)', headers: { 'cache-control': 'public, max-age=31536000, immutable' }, continue: true },
    { src: '/food/(.*)', headers: { 'cache-control': 'public, max-age=86400' }, continue: true },
    { src: '/(sw\\.js|index\\.html)?', headers: { 'cache-control': 'no-cache' }, continue: true },
    { src: server, dest: '/index' },
    { src: '^/$', dest: '/index.html' },
    { handle: 'filesystem' },
    { src: '/(.*)', dest: '/index.html' },
  ],
}, null, 2))
console.log('Vercel output ready in', out)
