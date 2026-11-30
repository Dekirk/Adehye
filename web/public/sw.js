// Offline rules (SDLC 03): cache public assets and the public catalogue only.
// Private API responses are never cached, and writes (orders, payments) are never queued or replayed.
const V = 'v2', SHELL = 'shell-' + V, ASSETS = 'assets-' + V, PUBLIC = 'public-' + V
self.addEventListener('install', e => {
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(['/', '/manifest.webmanifest', '/icons/icon.svg'])).then(() => self.skipWaiting()))
})
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => ![SHELL, ASSETS, PUBLIC].includes(k)).map(k => caches.delete(k)))).then(() => self.clients.claim()))
})
async function trim(name, max) { const c = await caches.open(name), ks = await c.keys(); for (const k of ks.slice(0, Math.max(0, ks.length - max))) await c.delete(k) }
async function networkFirst(req, name, key = req) {
  try {
    const r = await fetch(req)
    if (r.ok) { const copy = r.clone(); caches.open(name).then(c => c.put(key, copy)).then(() => trim(name, 60)) }
    return r
  } catch (err) { const hit = await caches.match(key); if (hit) return hit; throw err }
}
async function cacheFirst(req, name) {
  const hit = await caches.match(req)
  if (hit) return hit
  const r = await fetch(req)
  if (r.ok) { const copy = r.clone(); caches.open(name).then(c => c.put(req, copy)).then(() => trim(name, 150)) }
  return r
}
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url)
  if (e.request.method !== 'GET' || u.origin !== location.origin) return
  if (u.pathname.startsWith('/api/catalogue') || u.pathname === '/api/config') return e.respondWith(networkFirst(e.request, PUBLIC))
  if (u.pathname.startsWith('/api/') || u.pathname.startsWith('/sandbox') || u.pathname.startsWith('/webhooks')) return // always straight to the network
  if (e.request.mode === 'navigate') return e.respondWith(networkFirst(e.request, SHELL, '/'))
  if (/^\/(assets|icons|uploads|food)\//.test(u.pathname)) e.respondWith(cacheFirst(e.request, ASSETS))
})
self.addEventListener('push', e => {
  let d = {}
  try { d = e.data.json() } catch { /* ignore */ }
  e.waitUntil(self.registration.showNotification(d.title || 'Update', { body: d.body, icon: '/icons/icon-192.png', badge: '/icons/badge-96.png', data: { url: d.url || '/' }, tag: d.url }))
})
self.addEventListener('notificationclick', e => {
  e.notification.close()
  const url = new URL(e.notification.data?.url || '/', location.origin)
  if (url.origin !== location.origin) return
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(async ws => { const w = ws[0]; if (w) { await w.focus(); return w.navigate(url.href) } return self.clients.openWindow(url.href) }))
})
