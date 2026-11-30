// T01, T02, T04, T06: ordering, payments, dispatch, cancellation and ledger integrity.
import { beforeAll, describe, expect, it } from 'vitest'
import type { Db } from '../server/db.ts'
import { tick } from '../server/jobs.ts'
import { reconcile } from '../server/services/checkout.ts'
import { approvedRider, makeApp, order, payFor, status, webhook, world, type World } from './helpers.ts'
import { resetRateLimits } from '../server/limits.ts'

let app: any, db: Db, w: World
beforeAll(async () => { ({ app, db } = await makeApp()); w = await world(app, db) })
const act = (id: string, a: string, note = '') => w.owner.post(`/vendor/${w.vid}/orders/${id}/${a}`, { note })
const accounts = async (id: string) => Object.fromEntries((await db.query('select account, sum(amount)::int as n from ledger_entries where order_id=$1 group by account', [id])).rows.map(r => [r.account, r.n]))
const job = async () => (await w.rider.get('/rider/state')).json
const pinOf = async (id: string) => (await w.cust.get('/orders/' + id)).json.pin as string
async function toReady(id: string) {
  await payFor(app, db, w, id)
  for (const a of ['accept', 'preparing', 'ready']) expect((await act(id, a)).status).toBe(200)
}
async function rideAndDeliver(id: string, r = w.rider) {
  const s = (await r.get('/rider/state')).json
  expect((await r.post(`/rider/offers/${s.offers[0].id}/accept`)).status).toBe(200)
  expect((await r.post(`/rider/orders/${id}/pickup`)).status).toBe(200)
  expect((await r.post(`/rider/orders/${id}/deliver`, { pin: await pinOf(id) })).status).toBe(200)
}

describe('complete journey', () => {
  it('goes from cart to delivered and matches the SDLC unit economics (GHS 60 + 12)', async () => {
    const { id } = await order(w)
    const before = (await w.cust.get('/orders/' + id)).json
    expect(before).toMatchObject({ status: 'pending_payment', subtotal: 6000, delivery_fee: 1200, total: 7200 })
    expect(before.commission).toBeUndefined() // margins are not shown to customers
    await toReady(id)
    await rideAndDeliver(id)
    expect(await status(db, id)).toBe('delivered')
    const a = await accounts(id)
    expect(a.vendor_payable).toBe(-5100)
    expect(a.rider_payable).toBe(-900)
    expect(a.commission).toBe(-900)
    expect(a.delivery_margin).toBe(-300)
    expect(a.customer_funds).toBe(0)
    expect(Object.values(a).reduce((x: number, y: any) => x + y, 0)).toBe(0)
    const ev = (await w.cust.get('/orders/' + id)).json.events.map((e: any) => e.to_status)
    expect(ev).toEqual(['pending_payment', 'paid', 'accepted', 'preparing', 'ready', 'picked_up', 'delivered'])
    expect((await w.cust.post(`/orders/${id}/review`, { rating: 5, comment: 'Great' })).status).toBe(200)
  })
})
describe('server-side pricing', () => {
  it('rejects a total the browser made up', async () => {
    const r = await w.cust.post('/orders', { vendorId: w.vid, addressId: w.address, lines: [{ itemId: w.jollof, qty: 2 }], note: '', idempotencyKey: crypto.randomUUID(), expectedTotal: 1 })
    expect(r.json.code).toBe('price_changed')
  })
  it('creates one order for a repeated submission', async () => {
    const b = { vendorId: w.vid, addressId: w.address, lines: [{ itemId: w.jollof, qty: 1 }], note: '', idempotencyKey: crypto.randomUUID(), expectedTotal: 4200 }
    const [x, y] = await Promise.all([w.cust.post('/orders', b), w.cust.post('/orders', b)])
    expect(x.json.id).toBe(y.json.id)
  })
  it('keeps the original price on the order after the menu changes, and the database refuses edits', async () => {
    const { id } = await order(w)
    await db.query('update menu_items set price=9999 where id=$1', [w.jollof])
    expect((await w.cust.get('/orders/' + id)).json.items[0].unit_price).toBe(3000)
    await db.query('update menu_items set price=3000 where id=$1', [w.jollof])
    await expect(db.query('update order_items set unit_price=1 where order_id=$1', [id])).rejects.toThrow(/immutable/)
  })
  it('refuses unavailable, oversold, out-of-zone, closed, paused and over-capacity orders', async () => {
    await w.owner.patch(`/vendor/${w.vid}/items/${w.jollof}`, { available: false })
    expect((await order(w)).res.json.code).toBe('unavailable')
    await w.owner.patch(`/vendor/${w.vid}/items/${w.jollof}`, { available: true })
    expect((await order(w, 3, w.waakye)).res.json.code).toBe('stock')
    const far = (await w.cust.post('/addresses', { label: 'Accra', line: 'Far away', landmark: '', digital_address: '', notes: '', lat: 5.6, lng: -0.19 })).json.id
    expect((await w.cust.post('/quote', { vendorId: w.vid, addressId: far, lines: [{ itemId: w.jollof, qty: 1 }] })).json.code).toBe('out_of_zone')
    await w.owner.put(`/vendor/${w.vid}/accepting`, { accepting: false })
    expect((await order(w)).res.json.code).toBe('closed')
    await w.owner.put(`/vendor/${w.vid}/accepting`, { accepting: true })
    await w.admin.put('/admin/settings', { checkout_paused: true })
    expect((await order(w)).res.json.code).toBe('paused')
    await w.admin.put('/admin/settings', { checkout_paused: false })
    const { id } = await order(w); await payFor(app, db, w, id)
    await db.query('update zones set max_active_orders=1')
    expect((await order(w)).res.json.code).toBe('capacity')
    await db.query('update zones set max_active_orders=50')
    await w.admin.post(`/admin/orders/${id}/cancel`, { reason: 'test cleanup' })
  })
  it('sells the last portion once and returns stock when payment never arrives', async () => {
    const [a, b] = await Promise.all([order(w, 2, w.waakye), order(w, 2, w.waakye)])
    const ok = [a, b].filter(x => x.res.status === 200)
    expect(ok.length).toBe(1)
    await db.query(`update orders set created_at = now() - interval '2 hours' where id=$1`, [ok[0].id])
    await tick()
    expect(await status(db, ok[0].id)).toBe('cancelled')
    expect((await db.query('select stock from menu_items where id=$1', [w.waakye])).rows[0].stock).toBe(2)
  })
})
describe('payments', () => {
  it('records one payment and one ledger entry for duplicate and concurrent webhooks', async () => {
    const { id } = await order(w)
    const { reference } = await payFor(app, db, w, id)
    await Promise.all([webhook(app, 'charge.success', reference), webhook(app, 'charge.success', reference, { again: 1 }), w.cust.post(`/orders/${id}/check-payment`)])
    expect((await db.query(`select count(*)::int n from payments where order_id=$1 and status='success'`, [id])).rows[0].n).toBe(1)
    expect((await db.query(`select count(*)::int n from ledger_entries where order_id=$1 and account='customer_funds'`, [id])).rows[0].n).toBe(1)
    expect((await db.query(`select count(*)::int n from status_events where order_id=$1 and to_status='paid'`, [id])).rows[0].n).toBe(1)
    await w.cust.post(`/orders/${id}/cancel`, { reason: '' })
  })
  it('refuses a webhook with a bad signature', async () => {
    const { id } = await order(w)
    const p = await w.cust.post(`/orders/${id}/pay`)
    expect((await webhook(app, 'charge.success', p.json.reference, {}, () => 'nope')).status).toBe(401)
    expect(await status(db, id)).toBe('pending_payment')
  })
  it('never trusts the browser or an unverified event: pending stays pending', async () => {
    const { id } = await order(w)
    const p = await w.cust.post(`/orders/${id}/pay`)
    expect((await w.cust.post(`/orders/${id}/check-payment`)).json.status).toBe('pending')
    await webhook(app, 'charge.success', p.json.reference) // signed, but the provider does not confirm it
    expect(await status(db, id)).toBe('pending_payment')
  })
  it('holds an amount or currency mismatch for review instead of marking paid', async () => {
    const { id } = await order(w)
    const p = await w.cust.post(`/orders/${id}/pay`)
    await db.query(`update sandbox_transactions set status='success', amount=amount-1 where reference=$1`, [p.json.reference])
    await webhook(app, 'charge.success', p.json.reference)
    expect(await status(db, id)).toBe('pending_payment')
    const { id: id2 } = await order(w)
    const p2 = await w.cust.post(`/orders/${id2}/pay`)
    await db.query(`update sandbox_transactions set status='success', currency='NGN' where reference=$1`, [p2.json.reference])
    await webhook(app, 'charge.success', p2.json.reference)
    expect(await status(db, id2)).toBe('pending_payment')
    const m = (await w.admin.get('/admin/money')).json.mismatches.map((x: any) => x.reference)
    expect(m).toContain(p.json.reference); expect(m).toContain(p2.json.reference)
  })
  it('lets the customer retry after a failed payment', async () => {
    const { id } = await order(w)
    await payFor(app, db, w, id, 'failed')
    expect(await status(db, id)).toBe('payment_failed')
    await payFor(app, db, w, id)
    expect(await status(db, id)).toBe('paid')
    await w.cust.post(`/orders/${id}/cancel`, { reason: '' })
  })
  it('refunds automatically when payment arrives after the order was cancelled', async () => {
    const { id } = await order(w)
    const p = await w.cust.post(`/orders/${id}/pay`)
    await w.cust.post(`/orders/${id}/cancel`, { reason: '' })
    await db.query(`update sandbox_transactions set status='success' where reference=$1`, [p.json.reference])
    await webhook(app, 'charge.success', p.json.reference)
    const o = (await w.cust.get('/orders/' + id)).json
    expect(o.refunds[0]).toMatchObject({ amount: 4800 + 2400, status: 'completed' })
    expect(o.status).toBe('refunded')
    expect((await accounts(id)).customer_funds).toBe(0)
  })
  it('keeps one payment and refunds the other when a customer pays twice', async () => {
    const { id } = await order(w)
    const first = await w.cust.post(`/orders/${id}/pay`)
    await db.query(`update sandbox_transactions set status='failed' where reference=$1`, [first.json.reference])
    await webhook(app, 'charge.failed', first.json.reference)
    await payFor(app, db, w, id)
    await db.query(`update sandbox_transactions set status='success' where reference=$1`, [first.json.reference])
    await webhook(app, 'charge.success', first.json.reference)
    const o = (await w.cust.get('/orders/' + id)).json
    expect(o.status).toBe('paid')
    expect(o.refunds).toHaveLength(1)
    expect((await accounts(id)).customer_funds).toBe(-7200)
    await w.cust.post(`/orders/${id}/cancel`, { reason: '' })
    await tick()
    expect((await accounts(id)).customer_funds).toBe(0)
  })
  it('reconciles provider records against ours and flags the deliberate mismatch', async () => {
    const r = await reconcile(new Date(Date.now() - 864e5), new Date(Date.now() + 864e5))
    expect(r.checked).toBeGreaterThan(3)
    expect(r.issues.every(i => /we say mismatch/.test(i.problem))).toBe(true)
  })
})
describe('exceptions and refunds', () => {
  it('vendor rejection refunds in full, needs a reason and restores stock', async () => {
    const { id } = await order(w, 1, w.waakye); await payFor(app, db, w, id)
    expect((await act(id, 'reject')).status).toBe(400)
    expect((await act(id, 'reject', 'Gas finished')).status).toBe(200)
    await tick()
    expect(await status(db, id)).toBe('refunded')
    expect((await db.query('select stock from menu_items where id=$1', [w.waakye])).rows[0].stock).toBe(2)
    expect((await accounts(id)).customer_funds).toBe(0)
  })
  it('rejects automatically when the restaurant does not respond', async () => {
    const { id } = await order(w); await payFor(app, db, w, id)
    await db.query(`update orders set paid_at = now() - interval '1 hour' where id=$1`, [id])
    await tick()
    expect(await status(db, id)).toBe('refunded')
  })
  it('customer cannot cancel once the restaurant has accepted; out-of-order steps are refused', async () => {
    const { id } = await order(w); await payFor(app, db, w, id)
    expect((await act(id, 'ready')).status).toBe(409)
    await act(id, 'accept')
    expect((await w.cust.post(`/orders/${id}/cancel`, { reason: '' })).status).toBe(409)
    expect((await w.admin.post(`/admin/orders/${id}/cancel`, { reason: 'Kitchen fire' })).status).toBe(200)
    await tick()
    expect(await status(db, id)).toBe('refunded')
    expect((await db.query(`select count(*)::int n from assignments where order_id=$1 and status in ('offered','accepted')`, [id])).rows[0].n).toBe(0)
  })
})
describe('dispatch', () => {
  it('gives an order to exactly one of two riders who accept together', async () => {
    const r2 = await approvedRider(app, w.admin, w.zone)
    const { id } = await order(w); await toReady(id)
    const [a, b] = [(await w.rider.get('/rider/state')).json.offers[0], (await r2.get('/rider/state')).json.offers[0]]
    const res = await Promise.all([w.rider.post(`/rider/offers/${a.id}/accept`), r2.post(`/rider/offers/${b.id}/accept`)])
    expect(res.map(r => r.status).sort()).toEqual([200, 409])
    expect((await db.query(`select count(*)::int n from assignments where order_id=$1 and status='accepted'`, [id])).rows[0].n).toBe(1)
    const a1 = (await db.query(`select rider_id from assignments where order_id=$1 and status='accepted'`, [id])).rows[0].rider_id
    const other = a1 === w.rider.id ? r2.id : w.rider.id
    await expect(db.query(`insert into assignments(order_id,rider_id,status) values ($1,$2,'accepted')`, [id, other])).rejects.toThrow(/one_rider_per_order/)
    await w.admin.post(`/admin/orders/${id}/cancel`, { reason: 'test cleanup' })
    await r2.put('/rider/online', { online: false })
  })
  it('expires offers, retries, then escalates to manual dispatch', async () => {
    const { id } = await order(w); await payFor(app, db, w, id); await act(id, 'accept')
    const offer = (await job()).offers[0]
    for (let i = 0; i < 4; i++) { await db.query(`update orders set offer_expires_at = now() - interval '1 second' where id=$1`, [id]); await db.query(`update assignments set expires_at = now() - interval '1 second' where order_id=$1`, [id]); await tick() }
    expect((await db.query('select dispatch_state from orders where id=$1', [id])).rows[0].dispatch_state).toBe('manual')
    expect((await w.rider.post(`/rider/offers/${offer.id}/accept`)).status).toBe(409)
    expect((await w.admin.post(`/admin/orders/${id}/assign`, { riderId: w.rider.id })).status).toBe(200)
    expect((await job()).job.id).toBe(id)
    expect((await w.rider.post(`/rider/orders/${id}/release`, { reason: 'Flat tyre' })).status).toBe(200)
    expect((await job()).job).toBeNull()
    await w.admin.post(`/admin/orders/${id}/cancel`, { reason: 'test cleanup' })
  })
  it('needs the right PIN, locks after five wrong tries, and lets an admin confirm with a note', async () => {
    await resetRateLimits()
    const { id } = await order(w); await toReady(id)
    const s = await job()
    await w.rider.post(`/rider/offers/${s.offers[0].id}/accept`)
    expect((await w.rider.post(`/rider/orders/${id}/deliver`, { pin: '0000' })).status).toBe(403) // not picked up yet
    await w.rider.post(`/rider/orders/${id}/pickup`)
    const right = await pinOf(id), wrong = right === '1111' ? '2222' : '1111'
    for (let i = 0; i < 4; i++) expect((await w.rider.post(`/rider/orders/${id}/deliver`, { pin: wrong })).json.code).toBe('pin_wrong')
    expect((await w.rider.post(`/rider/orders/${id}/deliver`, { pin: wrong })).json.code).toBe('pin_locked')
    expect((await w.rider.post(`/rider/orders/${id}/deliver`, { pin: right })).json.code).toBe('pin_locked')
    expect((await w.admin.post(`/admin/orders/${id}/deliver`, { note: 'Customer confirmed by phone' })).status).toBe(200)
    expect(await status(db, id)).toBe('delivered')
  })
  it('shows the rider location to the customer only after pickup, with its time', async () => {
    const { id } = await order(w); await toReady(id)
    await w.rider.post(`/rider/offers/${(await job()).offers[0].id}/accept`)
    await w.rider.post('/rider/location', { lat: 6.69, lng: -1.62, accuracy: 10 })
    expect((await w.cust.get('/orders/' + id)).json.location).toBeNull()
    await w.rider.post(`/rider/orders/${id}/pickup`)
    await w.rider.post('/rider/location', { lat: 6.69, lng: -1.62, accuracy: 10 })
    expect((await w.cust.get('/orders/' + id)).json.location.recorded_at).toBeTruthy()
    await w.rider.post(`/rider/orders/${id}/deliver`, { pin: await pinOf(id) })
    expect((await w.cust.get('/orders/' + id)).json.location).toBeNull()
  })
})
describe('ledger', () => {
  it('balances overall, rejects unbalanced entries and cannot be edited', async () => {
    expect((await db.query('select sum(amount)::int n from ledger_entries')).rows[0].n).toBe(0)
    await expect(db.tx(q => q.query(`insert into ledger_entries(txn_key,kind,account,amount) values ('x','x','commission',5)`))).rejects.toThrow(/balance/)
    await expect(db.query('update ledger_entries set amount=1')).rejects.toThrow(/immutable/)
    await expect(db.query('delete from ledger_entries')).rejects.toThrow(/immutable/)
  })
})
