// T01, T03, T05, T08: accounts, isolation between roles, administrator controls, settlements, uploads, backup.
import { beforeAll, describe, expect, it } from 'vitest'
import { migrate, openPglite, type Db } from '../server/db.ts'
import { computeFees, isOpenAt, normalisePhone, TRANSITIONS } from '../shared/domain.ts'
import { tick } from '../server/jobs.ts'
import { resetRateLimits } from '../server/limits.ts'
import { totpAt } from '../server/util.ts'
import { REAL_PG } from './setup-db.ts'
import { adminUser, Client, makeApp, order, payFor, PW, user, world, type World } from './helpers.ts'

let app: any, db: Db, w: World, oid: string
beforeAll(async () => {
  ({ app, db } = await makeApp())
  const anon = new Client(app)
  expect((await anon.get('/catalogue')).json).toEqual({ vendors: [], zones: [] }) // genuine empty state
  w = await world(app, db)
  oid = (await order(w)).id
  await payFor(app, db, w, oid)
})

describe('accounts', () => {
  it('needs a verified email to order, and rejects weak or duplicate details', async () => {
    await resetRateLimits()
    const c = new Client(app)
    expect((await c.post('/auth/register', { name: 'Yaw', email: 'yaw@test.local', phone: '0551112223', password: 'short' })).status).toBe(400)
    expect((await c.post('/auth/register', { name: 'Yaw', email: 'yaw@test.local', phone: '12345', password: PW })).status).toBe(400)
    expect((await c.post('/auth/register', { name: 'Yaw', email: 'yaw@test.local', phone: '0551112223', password: PW })).status).toBe(200)
    expect((await c.post('/orders', {})).json.code).toBe('unverified')
    expect((await new Client(app).post('/auth/register', { name: 'Yaw', email: 'YAW@test.local', phone: '0551112229', password: PW })).status).toBe(409)
    expect((await c.post('/auth/verify', { code: '000000' })).json.code).toBe('code')
  })
  it('signs in by email or phone, limits guessing, and signs out', async () => {
    await resetRateLimits()
    const c = new Client(app)
    expect((await c.post('/auth/login', { identifier: w.cust.email, password: PW })).status).toBe(200)
    expect((await c.post('/auth/logout')).status).toBe(200)
    expect((await c.get('/orders')).status).toBe(401)
    let last = 0
    for (let i = 0; i < 12; i++) last = (await c.post('/auth/login', { identifier: 'nobody@test.local', password: 'x' })).status
    expect(last).toBe(429)
    await resetRateLimits()
  })
  it('resets a password, ends old sessions, and does not reveal who has an account', async () => {
    const u = await user(app)
    const r = await new Client(app).post('/auth/reset/send', { email: u.email })
    expect((await new Client(app).post('/auth/reset/send', { email: 'ghost@test.local' })).status).toBe(200)
    expect((await new Client(app).post('/auth/reset', { email: u.email, code: r.json.devCode, password: 'brand-new-pass-9' })).status).toBe(200)
    expect((await u.get('/addresses')).status).toBe(401)
  })
  it('exports and deletes a customer account', async () => {
    const u = await user(app)
    expect((await u.get('/auth/export')).json.profile.email).toBe(u.email)
    expect((await u.post('/auth/delete', { password: 'wrong' })).status).toBe(400)
    expect((await u.post('/auth/delete', { password: PW })).status).toBe(200)
    expect((await db.query('select email,full_name from users where id=$1', [u.id])).rows[0].full_name).toBe('Deleted user')
  })
})
describe('isolation', () => {
  it('hides an order from strangers, other vendors and unassigned riders', async () => {
    const stranger = await user(app)
    expect((await stranger.get('/orders/' + oid)).status).toBe(404)
    expect((await w.rider.get('/orders/' + oid)).status).toBe(404)
    expect((await stranger.post(`/orders/${oid}/cancel`, { reason: '' })).status).toBe(404)
    expect((await stranger.post(`/orders/${oid}/pay`)).status).toBe(404)
    expect((await new Client(app).get('/orders/' + oid)).status).toBe(401)
  })
  it('gives the vendor the food but not the address, PIN or payment', async () => {
    const o = (await w.owner.get(`/vendor/${w.vid}/orders/${oid}`)).json
    expect(o.items).toHaveLength(1)
    expect(o.delivery).toBeNull(); expect(o.pin).toBeNull(); expect(o.payments).toEqual([]); expect(o.rider_payable).toBeUndefined()
  })
  it('gives the assigned rider the address but not the PIN', async () => {
    await w.owner.post(`/vendor/${w.vid}/orders/${oid}/accept`)
    const s = (await w.rider.get('/rider/state')).json
    expect(JSON.stringify(s.offers)).not.toMatch(/House 1/)
    await w.rider.post(`/rider/offers/${s.offers[0].id}/accept`)
    const j = (await w.rider.get('/rider/state')).json.job
    expect(j.delivery.line).toBe('House 1'); expect(j.pin).toBeNull(); expect(j.payments).toEqual([]); expect(j.vendor_payable).toBeUndefined()
  })
  it('stops one vendor touching another vendor menu or orders', async () => {
    const other = await user(app)
    const mine = (await other.post('/vendor/apply', { name: 'Other Kitchen', description: '', phone: '0241234568', address: 'Asafo', permit_no: '', lat: 6.68, lng: -1.62, cuisines: [] })).json.id
    expect((await other.put(`/vendor/${w.vid}/items/${w.jollof}`, { name: 'Hacked', description: '', price: 100, category_id: null, image_url: null, available: true, stock: null })).status).toBe(403)
    expect((await other.put(`/vendor/${mine}/items/${w.jollof}`, { name: 'Hacked', description: '', price: 100, category_id: null, image_url: null, available: true, stock: null })).status).toBe(404)
    expect((await other.post(`/vendor/${mine}/orders/${oid}/accept`)).status).toBe(403)
    expect((await other.put(`/vendor/${mine}/accepting`, { accepting: true })).status).toBe(409) // not approved
    expect((await new Client(app).get('/catalogue')).json.vendors.map((v: any) => v.name)).toEqual(['Test Kitchen'])
  })
  it('enforces it in the database too: the app role sees nothing by default', async () => {
    const seen = await db.asUser({ id: null }, async q => (await q.query('select (select count(*) from orders)::int o, (select count(*) from order_secrets)::int s, (select count(*) from ledger_entries)::int l, (select count(*) from addresses)::int a')).rows[0])
    expect(seen).toEqual({ o: 0, s: 0, l: 0, a: 0 })
    for (const t of ['users', 'sessions', 'otps', 'user_roles', 'settings', 'payment_events', 'push_subscriptions'])
      await expect(db.asUser({ id: w.admin.id, mfa: true }, q => q.query(`select * from ${t}`))).rejects.toThrow(/permission denied/)
    await expect(db.asUser({ id: w.cust.id }, q => q.query(`update orders set status='delivered'`))).rejects.toThrow(/permission denied/)
    const off = await db.query(`select relname from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and relkind='r' and not relrowsecurity`)
    expect(off.rows).toEqual([])
  })
})
describe('administration', () => {
  it('refuses non-admins everywhere, and admins without two-step verification', async () => {
    const paths = ['overview', 'orders', 'vendors', 'riders', 'zones', 'settings', 'refunds', 'money', 'support', 'people', 'audit', 'reconcile']
    for (const p of paths) expect((await w.cust.get('/admin/' + p)).status, p).toBe(403)
    const fresh = new Client(app)
    await fresh.post('/auth/login', { identifier: w.admin.email, password: PW })
    expect((await fresh.get('/admin/orders')).json.code).toBe('mfa')
    expect((await fresh.get('/orders/' + oid)).status).toBe(404) // admin power needs MFA in the database as well
    const replay = totpAt(w.admin.secret, (await db.query('select mfa_last_step n from users where id=$1', [w.admin.id])).rows[0].n)
    expect((await fresh.post('/auth/mfa/verify', { code: replay })).status).toBe(400)
  })
  it('limits each admin to their scope', async () => {
    const ops = await adminUser(app, db, 'admin_ops'), fin = await adminUser(app, db, 'admin_finance')
    expect((await ops.get('/admin/money')).status).toBe(403)
    expect((await ops.put('/admin/settings', { commission_bps: 0 })).status).toBe(403)
    expect((await ops.put('/admin/settings', { checkout_paused: false })).status).toBe(200)
    expect((await fin.put('/admin/vendors/' + w.vid, { status: 'suspended', zone_id: null, commission_bps: null })).status).toBe(403)
    expect((await ops.post(`/admin/people/${ops.id}/roles`, { role: 'admin_super', grant: true })).status).toBe(403)
  })
  it('audits role changes and signs the person out', async () => {
    const u = await user(app)
    expect((await w.admin.post(`/admin/people/${u.id}/roles`, { role: 'admin_ops', grant: true })).status).toBe(200)
    expect((await u.get('/addresses')).status).toBe(401)
    const log = (await w.admin.get('/admin/audit')).json
    expect(log.some((l: any) => l.action === 'role.granted' && l.target === u.id)).toBe(true)
    await expect(db.query('delete from audit_logs')).rejects.toThrow(/immutable/)
  })
  it('pays out once, with a second person confirming', async () => {
    await w.owner.post(`/vendor/${w.vid}/orders/${oid}/preparing`); await w.owner.post(`/vendor/${w.vid}/orders/${oid}/ready`)
    await w.rider.post(`/rider/orders/${oid}/pickup`)
    await w.rider.post(`/rider/orders/${oid}/deliver`, { pin: (await w.cust.get('/orders/' + oid)).json.pin })
    const fin = await adminUser(app, db, 'admin_finance')
    expect((await fin.post('/admin/settlements', { party: 'vendor', partyId: w.vid })).status).toBe(200)
    expect((await fin.post('/admin/settlements', { party: 'vendor', partyId: w.vid })).status).toBe(409)
    const s = (await fin.get('/admin/money')).json.settlements[0]
    expect(s.amount).toBe(5100)
    expect((await fin.post(`/admin/settlements/${s.id}/paid`, { reference: 'MOMO-1' })).status).toBe(403)
    expect((await w.admin.post(`/admin/settlements/${s.id}/paid`, { reference: 'MOMO-1' })).status).toBe(200)
    expect((await w.admin.post(`/admin/settlements/${s.id}/paid`, { reference: 'MOMO-1' })).status).toBe(409)
    expect((await w.owner.get(`/vendor/${w.vid}/earnings`)).json.owed).toBe(0)
  })
  it('post-delivery refund needs a second approver, cannot exceed the payment, and is audited', async () => {
    const ask = (amount: number) => w.admin.post(`/admin/orders/${oid}/refund`, { amount, reason: 'Missing item', chargeTo: 'vendor' })
    expect((await ask(99999)).status).toBe(409)
    const r = await ask(3000)
    expect((await w.admin.post(`/admin/refunds/${r.json.id}/approve`)).status).toBe(403)
    const fin = await adminUser(app, db, 'admin_finance')
    expect((await fin.post(`/admin/refunds/${r.json.id}/approve`)).status).toBe(200)
    await tick()
    expect((await ask(4300)).status).toBe(409)
    expect((await w.owner.get(`/vendor/${w.vid}/earnings`)).json.owed).toBe(-3000)
    expect((await db.query('select sum(amount)::int n from ledger_entries')).rows[0].n).toBe(0)
  })
  it('suspending someone ends their session at once', async () => {
    const u = await user(app)
    await w.admin.post(`/admin/people/${u.id}/status`, { status: 'suspended', reason: 'Fraud review' })
    expect((await u.get('/addresses')).status).toBe(401)
    expect((await u.post('/auth/login', { identifier: u.email, password: PW })).json.code).toBe('suspended')
  })
})
describe('support', () => {
  it('opens a case on an order, gets a reply, and stays private', async () => {
    const r = await w.cust.post('/support', { orderId: oid, subject: 'Missing item', message: 'No kelewele', wantsRefund: true })
    await w.admin.post('/admin/support/' + r.json.id, { message: 'Looking into it', status: 'pending' })
    expect((await w.cust.get('/support/' + r.json.id)).json.messages).toHaveLength(2)
    expect((await (await user(app)).get('/support/' + r.json.id)).status).toBe(404)
    expect((await (await user(app)).post('/support', { orderId: oid, subject: 'Not mine', message: 'hello', wantsRefund: true })).status).toBe(404)
  })
})
describe('web security', () => {
  it('refuses cross-site writes and sets protective headers; private data is never cacheable', async () => {
    expect((await w.cust.call('POST', '/api/notifications/read', {}, { origin: 'https://evil.example' })).json.code).toBe('origin')
    const r = await w.cust.get('/orders')
    expect(r.headers.get('cache-control')).toBe('no-store')
    expect(r.headers.get('content-security-policy')).toContain(`frame-ancestors 'none'`)
  })
  it('accepts real images only', async () => {
    const up = (b: Uint8Array) => w.owner.call('POST', `/api/vendor/${w.vid}/images`, b)
    expect((await up(new TextEncoder().encode('<script>alert(1)</script>'))).status).toBe(400)
    expect((await w.cust.call('POST', `/api/vendor/${w.vid}/images`, new Uint8Array([0xff, 0xd8, 0xff]))).status).toBe(403)
  })
  it('handles injection attempts as plain text', async () => {
    expect((await new Client(app).get(`/catalogue?q=${encodeURIComponent("'; drop table orders; --")}`)).json.vendors).toEqual([])
    expect((await w.cust.get(`/orders/${encodeURIComponent("1' or '1'='1")}`)).status).toBe(404)
  })
})
describe.skipIf(REAL_PG)('backup', () => {
  it('restores into an isolated database with the same figures', async () => {
    const copy = await openPglite(undefined, (await db.dump())!)
    await migrate(copy)
    const count = async (d: Db) => (await d.query('select (select count(*) from orders)::int o, (select count(*) from ledger_entries)::int l, (select sum(amount) from ledger_entries)::int s')).rows[0]
    expect(await count(copy)).toEqual(await count(db))
    await copy.close()
  })
})
describe('rules', () => {
  it('phones, hours, fees, transitions', () => {
    expect(normalisePhone('024 123 4567')).toBe('+233241234567'); expect(normalisePhone('+233 55 123 4567')).toBe('+233551234567'); expect(normalisePhone('999')).toBeNull()
    const late = [{ dow: 5, open_min: 1080, close_min: 120 }] // Friday 18:00 to 02:00
    expect(isOpenAt(late, new Date('2026-11-27T19:00:00Z'))).toBe(true); expect(isOpenAt(late, new Date('2026-11-28T01:00:00Z'))).toBe(true); expect(isOpenAt(late, new Date('2026-11-28T03:00:00Z'))).toBe(false)
    expect(computeFees({ subtotal: 6000, distanceM: 2000, baseFee: 1000, perKm: 110, commissionBps: 1500, riderShareBps: 7500, serviceFee: 100 })).toMatchObject({ delivery_fee: 1250, total: 7350 })
    expect(Object.keys(TRANSITIONS.delivered)).toEqual([])
  })
})
