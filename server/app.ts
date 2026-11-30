import { existsSync, readFileSync } from 'node:fs'
import { extname, join, normalize } from 'node:path'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { getCookie } from 'hono/cookie'
import { streamSSE } from 'hono/streaming'
import { APP_ENV, cfg, IS_PROD, SERVERLESS } from './config.ts'
import { db, listen, pay } from './context.ts'
import { vapidPublicKey } from './notify.ts'
import { AppError, safeEqual } from './util.ts'
import { slowTick, tick } from './jobs.ts'
import { securityHeaders } from './headers.ts'
import { BRAND } from '../shared/brand.ts'
import { handleWebhook } from './services/checkout.ts'
import { clientIp, loadMe, me, memoryLimit, type Env } from './api/http.ts'
import { auth } from './api/auth.ts'
import { customer } from './api/customer.ts'
import { vendor } from './api/vendor.ts'
import { rider } from './api/rider.ts'
import { admin } from './api/admin.ts'
import { adminPhotos } from './api/adminPhotos.ts'
import { sandboxRoutes } from './api/sandboxPage.ts'

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.json': 'application/json', '.ico': 'image/x-icon',
}
export function createApp(distDir = 'dist') {
  const app = new Hono<Env>()
  const headers = securityHeaders()
  app.use(async (c, next) => {
    c.set('ip', clientIp(c))
    await next()
    for (const [k, v] of Object.entries(headers)) c.header(k, v)
  })
  app.onError((err: any, c) => {
    if (err instanceof AppError) return c.json({ error: err.message, code: err.code }, err.status as any)
    if (err.code === '23505') return c.json({ error: 'That conflicts with something that already exists.', code: 'conflict' }, 409)
    console.error('[error]', c.req.method, c.req.path, err.message) // never logs bodies, cookies or personal data
    return c.json({ error: 'Something went wrong on our side. Please try again.', code: 'server' }, 500)
  })

  // Webhook is authenticated by signature, so it sits before the cookie and origin checks.
  app.post('/webhooks/paystack', bodyLimit({ maxSize: 200_000 }), async c => {
    const raw = await c.req.text()
    return c.json({ result: await handleWebhook(raw, c.req.header('x-paystack-signature') ?? '') })
  })
  app.get('/healthz', async c => { await db().query('select 1'); return c.json({ ok: true }) })

  // Background work on serverless: Supabase Cron calls this every few seconds (docs/02-SUPABASE.md).
  app.post('/api/cron', async c => {
    if (!cfg.cronSecret || !safeEqual(c.req.header('authorization') ?? '', 'Bearer ' + cfg.cronSecret)) throw new AppError(401, 'No.', 'cron')
    await (c.req.query('job') === 'slow' ? slowTick() : tick())
    return c.json({ ok: true })
  })

  const api = new Hono<Env>()
  api.use(bodyLimit({ maxSize: 2_100_000, onError: () => { throw new AppError(413, 'That is too large.', 'too_large') } }))
  api.use(async (c, next) => {
    memoryLimit('api:' + c.get('ip'), 600, 60)
    if (!['GET', 'HEAD'].includes(c.req.method)) {
      // Cross-site request protection on top of SameSite cookies.
      const origin = c.req.header('origin')
      if (origin && new URL(origin).host !== c.req.header('host') && origin !== cfg.appUrl) throw new AppError(403, 'Cross-site request refused.', 'origin')
    }
    c.set('me', await loadMe(getCookie(c, 'sid')))
    c.header('cache-control', c.req.path.startsWith('/api/catalogue') ? 'public, max-age=15' : 'no-store')
    await next()
  })
  api.get('/config', async c => c.json({ photos: (await db().query('select id,kind,name,keywords,url,sort from site_photos order by sort, name')).rows, brand: BRAND, env: APP_ENV, vapid: vapidPublicKey(), tileUrl: cfg.tileUrl, payments: pay().name, live: SERVERLESS ? 'poll' : 'stream' }))
  api.get('/stream', c => {
    const m = me(c)
    return streamSSE(c, async s => {
      const off = listen(m.id, (topic, id) => void s.writeSSE({ event: topic, data: id ?? '' }).catch(() => {}))
      s.onAbort(off)
      await s.writeSSE({ event: 'hello', data: '' })
      while (!s.aborted && !s.closed) {
        await s.sleep(25000)
        // Signing out or being suspended ends the stream too.
        if (!(await db().query('select 1 from sessions where token_hash=$1 and expires_at>now()', [m.tokenHash])).rows[0]) break
        await s.writeSSE({ event: 'ping', data: '' })
      }
      off()
    })
  })
  api.route('/auth', auth)
  api.route('/vendor', vendor)
  api.route('/rider', rider)
  api.route('/admin', admin)
  api.route('/admin', adminPhotos)
  api.route('/', customer)
  api.all('*', c => c.json({ error: 'Not found.', code: 'not_found' }, 404))
  app.route('/api', api)
  if (!IS_PROD && pay().name === 'sandbox') app.route('/sandbox', sandboxRoutes)

  app.get('/manifest.webmanifest', c => c.body(JSON.stringify({
    id: '/', name: `${BRAND.name} food delivery`, short_name: BRAND.name, description: `${BRAND.tagline}, delivered across ${BRAND.city}.`,
    start_url: '/?source=pwa', scope: '/', display: 'standalone', orientation: 'portrait', background_color: BRAND.gold, theme_color: BRAND.gold, lang: 'en-GH', categories: ['food', 'shopping'],
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' }, { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    shortcuts: [{ name: 'My orders', url: '/orders' }, { name: 'Ride', url: '/rider' }],
  }), 200, { 'content-type': 'application/manifest+json' }))

  function file(root: string, path: string, immutable: boolean) {
    const full = normalize(join(root, path))
    if (!full.startsWith(normalize(root)) || !existsSync(full) || !extname(full)) return null
    return new Response(readFileSync(full) as any, { headers: { 'content-type': MIME[extname(full)] ?? 'application/octet-stream', 'cache-control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache' } })
  }
  app.get('/uploads/:name', c => file(join(cfg.dataDir, 'uploads'), c.req.param('name'), true) ?? c.notFound())
  app.get('*', c => {
    const p = decodeURIComponent(new URL(c.req.url).pathname)
    const hit = file(distDir, p, p.startsWith('/assets/'))
    if (hit) return c.newResponse(hit.body, hit)
    if (extname(p)) return c.notFound()
    return existsSync(join(distDir, 'index.html')) ? c.html(readFileSync(join(distDir, 'index.html'), 'utf8'), 200, { 'cache-control': 'no-cache' }) : c.text('Run "npm run build" first.', 503)
  })
  return app
}
