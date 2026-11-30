import { Hono } from 'hono'
import { adminIds, db, run } from '../context.ts'
import { bad, conflict } from '../util.ts'
import { normalisePhone } from '../../shared/domain.ts'
import { acceptOffer, declineOffer, deliver, pickUp, releaseAssignment, saveLocation, setOnline } from '../services/dispatch.ts'
import { owed } from '../services/ledger.ts'
import { orderDetail } from './orderView.ts'
import { Payout } from './vendor.ts'
import { body, id, lat, lng, me, memoryLimit, rider as need, str, verified, viewer, z, type Env } from './http.ts'

export const rider = new Hono<Env>()

rider.post('/apply', async c => {
  const m = verified(c)
  const b = await body(c, z.object({ vehicle: z.enum(['motorbike', 'bicycle', 'car']), plate: str(20), licence_no: str(40), id_no: str(40, 4) }))
  if (b.vehicle !== 'bicycle' && (!b.plate || !b.licence_no)) throw bad('Enter your number plate and driving licence number.')
  await run(async (q, fx) => {
    const r = await q.query(`insert into riders(user_id,vehicle,plate,licence_no,id_no) values ($1,$2,$3,$4,$5)
      on conflict (user_id) do update set vehicle=$2,plate=$3,licence_no=$4,id_no=$5,status='pending' where riders.status in ('pending','rejected') returning user_id`, [m.id, b.vehicle, b.plate, b.licence_no, b.id_no])
    if (!r.rows[0]) throw conflict('You already have a rider profile.')
    for (const a of await adminIds(q)) fx.push({ kind: 'notify', userId: a, title: 'Rider application', body: m.name, url: '/admin/riders' })
  })
  return c.json({ ok: true })
})
rider.get('/state', async c => {
  const m = me(c)
  const profile = (await db().asUser(viewer(m), q => q.query(`select r.status,r.online,r.vehicle,r.plate,r.last_seen_at,z.name as zone,
    (select json_build_object('network',network,'number',number,'holder',holder) from payout_accounts where party='rider' and party_id=r.user_id) as payout
    from riders r left join zones z on z.id=r.zone_id where r.user_id=$1`, [m.id]))).rows[0] ?? null
  if (!profile || profile.status !== 'approved') return c.json({ profile, offers: [], job: null })
  // Offers show the pickup and pay, and only the straight-line distance to the customer, never the address.
  const offers = (await db().query(`select a.id, a.expires_at, o.code, o.rider_payable, o.distance_m, v.name as vendor, v.address as vendor_address, v.lat, v.lng
    from assignments a join orders o on o.id=a.order_id join vendors v on v.id=o.vendor_id
    where a.rider_id=$1 and a.status='offered' and a.expires_at > now() and o.dispatch_state='offering' order by a.offered_at`, [m.id])).rows
  const j = (await db().query(`select order_id from assignments where rider_id=$1 and status in ('accepted','picked_up')`, [m.id])).rows[0]
  return c.json({ profile, offers, job: j ? await orderDetail(viewer(m), j.order_id) : null })
})
rider.put('/online', async c => {
  const m = need(c)
  const b = await body(c, z.object({ online: z.boolean() }))
  await setOnline(m.id, b.online)
  return c.json({ ok: true })
})
rider.post('/offers/:id/accept', async c => c.json({ orderId: await acceptOffer(need(c).id, id(c)) }))
rider.post('/offers/:id/decline', async c => { await declineOffer(need(c).id, id(c)); return c.json({ ok: true }) })
rider.post('/orders/:id/pickup', async c => { await pickUp(need(c).id, id(c)); return c.json({ ok: true }) })
rider.post('/orders/:id/release', async c => {
  const m = need(c), b = await body(c, z.object({ reason: str(200, 3) }))
  await releaseAssignment({ id: m.id, admin: false }, id(c), b.reason)
  return c.json({ ok: true })
})
rider.post('/orders/:id/deliver', async c => {
  const m = need(c), b = await body(c, z.object({ pin: z.string().regex(/^\d{4}$/, 'Enter the 4-digit PIN.') }))
  await deliver(m.id, id(c), b.pin)
  return c.json({ ok: true })
})
rider.post('/location', async c => {
  const m = need(c)
  memoryLimit('loc:' + m.id, 40, 60)
  await saveLocation(m.id, await body(c, z.object({ lat, lng, accuracy: z.number().min(0).max(100000).optional() })))
  return c.json({ ok: true })
})
rider.put('/payout', async c => {
  const m = need(c), b = await body(c, Payout)
  const number = normalisePhone(b.number)
  if (!number) throw bad('Enter a Ghana mobile money number.')
  await run(async q => {
    await q.query(`insert into payout_accounts(party,party_id,network,number,holder) values ('rider',$1,$2,$3,$4) on conflict (party,party_id) do update set network=$2,number=$3,holder=$4,updated_at=now()`, [m.id, b.network, number, b.holder])
    await q.query(`insert into audit_logs(actor_id,action,target) values ($1,'payout.changed',$1::text)`, [m.id])
  })
  return c.json({ ok: true })
})
rider.get('/earnings', async c => {
  const m = need(c)
  const owedNow = await owed(db(), 'rider', m.id)
  return c.json({
    owed: owedNow,
    ...(await db().asUser(viewer(m), async q => ({
      deliveries: (await q.query(`select o.code, o.rider_payable, a.delivered_at from assignments a join orders o on o.id=a.order_id where a.rider_id=$1 and a.status='delivered' order by a.delivered_at desc limit 50`, [m.id])).rows,
      settlements: (await q.query(`select id,amount,status,external_ref,created_at,paid_at from settlements where party='rider' and party_id=$1 order by created_at desc limit 30`, [m.id])).rows,
    }))),
  })
})
