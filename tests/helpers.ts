import { boot } from '../server/boot.ts'
import type { Db } from '../server/db.ts'
import { testDb } from './setup-db.ts'
import { createApp } from '../server/app.ts'
import { sandboxSign } from '../server/payments/sandbox.ts'
import { resetRateLimits } from '../server/limits.ts'
import { totpAt } from '../server/util.ts'

/** A tiny browser: keeps its own cookie. */
export class Client {
  app: any; cookie = ''
  constructor(app: any) { this.app = app }
  async call(method: string, path: string, body?: any, headers: Record<string, string> = {}) {
    const r: Response = await this.app.request('http://localhost' + path, {
      method, headers: { 'content-type': 'application/json', host: 'localhost', origin: 'http://localhost', ...(this.cookie ? { cookie: this.cookie } : {}), ...headers },
      body: body === undefined ? undefined : body instanceof Uint8Array ? (body as any) : JSON.stringify(body),
    })
    const sc = r.headers.get('set-cookie')
    if (sc?.startsWith('sid=')) this.cookie = sc.split(';')[0]
    const text = await r.text()
    let json: any = text
    try { json = JSON.parse(text) } catch { /* html */ }
    return { status: r.status, json, headers: r.headers }
  }
  get = (p: string) => this.call('GET', '/api' + p)
  post = (p: string, b: any = {}) => this.call('POST', '/api' + p, b)
  put = (p: string, b: any) => this.call('PUT', '/api' + p, b)
  patch = (p: string, b: any) => this.call('PATCH', '/api' + p, b)
  del = (p: string) => this.call('DELETE', '/api' + p)
}
let n = 0
export const PW = 'test-password-1'
export async function makeApp() {
  const db = await boot(await testDb())
  return { db, app: createApp('does-not-exist') }
}
export async function user(app: any, name = 'Test Person') {
  await resetRateLimits()
  const c = new Client(app), i = ++n
  const email = `u${i}@test.local`
  const r = await c.post('/auth/register', { name, email, phone: '024' + String(1000000 + i), password: PW })
  if (r.status !== 200) throw new Error(JSON.stringify(r.json))
  await c.post('/auth/verify', { code: r.json.devCode })
  const me = (await c.get('/auth/me')).json.user
  return Object.assign(c, { id: me.id as string, email })
}
export async function adminUser(app: any, db: Db, role = 'admin_super') {
  const c = await user(app, 'Admin ' + role)
  await db.query('insert into user_roles(user_id,role) values ($1,$2)', [c.id, role])
  const s = await c.post('/auth/mfa/setup')
  const r = await c.post('/auth/mfa/verify', { code: totpAt(s.json.secret, Math.floor(Date.now() / 30000)) })
  if (r.status !== 200) throw new Error(JSON.stringify(r.json))
  return Object.assign(c, { secret: s.json.secret as string })
}
export const KUMASI = { lat: 6.6885, lng: -1.6244 }
/** An approved, open restaurant with two dishes, a zone, a customer with an address, and one online rider. */
export async function world(app: any, db: Db) {
  const admin = await adminUser(app, db), zone = (await admin.post('/admin/zones', { name: 'Zone ' + ++n, center_lat: KUMASI.lat, center_lng: KUMASI.lng, radius_m: 5000, base_fee: 1200, per_km_fee: 0, max_active_orders: 50, active: true })).json.id as string
  const owner = await user(app, 'Vendor Owner')
  const vid = (await owner.post('/vendor/apply', { name: 'Test Kitchen', description: '', phone: '0241234567', address: 'Adum, Kumasi', permit_no: 'P1', ...KUMASI, cuisines: ['Jollof'] })).json.id as string
  await admin.put('/admin/vendors/' + vid, { status: 'approved', zone_id: zone, commission_bps: null })
  await owner.put(`/vendor/${vid}/hours`, [0, 1, 2, 3, 4, 5, 6].map(dow => ({ dow, open_min: 0, close_min: 1440 })))
  await owner.put(`/vendor/${vid}/accepting`, { accepting: true })
  const item = async (name: string, price: number, stock: number | null = null) => (await owner.post(`/vendor/${vid}/items`, { name, description: '', price, category_id: null, image_url: null, available: true, stock })).json.id as string
  const jollof = await item('Jollof', 3000), waakye = await item('Waakye', 2500, 2)
  const cust = await user(app, 'Ama Customer')
  const address = (await cust.post('/addresses', { label: 'Home', line: 'House 1', landmark: '', digital_address: '', notes: '', ...KUMASI })).json.id as string
  const rider = await approvedRider(app, admin, zone)
  return { admin, zone, owner, vid, jollof, waakye, cust, address, rider }
}
export async function approvedRider(app: any, admin: Client, zone: string) {
  const r = await user(app, 'Kofi Rider')
  await r.post('/rider/apply', { vehicle: 'motorbike', plate: 'AS-1', licence_no: 'L1', id_no: 'GHA-1' })
  await admin.put('/admin/riders/' + r.id, { status: 'approved', zone_id: zone })
  await r.put('/rider/online', { online: true })
  return r
}
export type World = Awaited<ReturnType<typeof world>>
export async function order(w: World, qty = 2, item = w.jollof) {
  const lines = [{ itemId: item, qty }]
  const q = await w.cust.post('/quote', { vendorId: w.vid, addressId: w.address, lines })
  if (q.status !== 200) return { id: '', res: q }
  const res = await w.cust.post('/orders', { vendorId: w.vid, addressId: w.address, lines, note: '', idempotencyKey: crypto.randomUUID(), expectedTotal: q.json.total })
  return { id: res.json.id as string, res }
}
export async function payFor(app: any, db: Db, w: World, id: string, outcome: 'success' | 'failed' = 'success') {
  const p = await w.cust.post(`/orders/${id}/pay`)
  if (p.status !== 200) throw new Error(JSON.stringify(p.json))
  await db.query('update sandbox_transactions set status=$2 where reference=$1', [p.json.reference, outcome])
  return { reference: p.json.reference as string, hook: await webhook(app, 'charge.' + outcome, p.json.reference) }
}
export async function webhook(app: any, event: string, reference: string, extra = {}, sign = sandboxSign) {
  const raw = JSON.stringify({ event, data: { reference, ...extra } })
  const r: Response = await app.request('http://localhost/webhooks/paystack', { method: 'POST', headers: { 'x-paystack-signature': sign(raw) }, body: raw })
  return { status: r.status, json: await r.json() as any }
}
export const status = async (db: Db, id: string) => (await db.query('select status from orders where id=$1', [id])).rows[0].status as string
