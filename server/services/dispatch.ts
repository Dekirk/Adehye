// Finding a rider: timed offers, atomic claim, manual fallback, pickup, PIN-confirmed delivery, GPS.
import type { Q } from '../db.ts'
import { adminIds, audit, getSettings, run, type Fx } from '../context.ts'
import { bad, conflict, forbidden, notFound, safeEqual } from '../util.ts'
import { postDelivery } from './ledger.ts'
import { lockOrder, transition, watchers } from './orders.ts'

export async function startDispatch(q: Q, fx: Fx, o: any) {
  await q.query(`update orders set dispatch_state='offering', dispatch_round=0 where id=$1`, [o.id])
  o.dispatch_round = 0
  await offerRound(q, fx, o)
}
/** Offer to every approved, online, free rider in the zone at once; the first to accept wins. */
export async function offerRound(q: Q, fx: Fx, o: any) {
  const s = await getSettings(q)
  const round = o.dispatch_round + 1
  await q.query(`update assignments set status='expired' where order_id=$1 and status='offered'`, [o.id])
  const riders = (await q.query(`select r.user_id from riders r join users u on u.id=r.user_id
    where r.status='approved' and u.status='active' and r.online and r.zone_id=$1 and r.user_id <> $3
      and not exists (select 1 from assignments a where a.rider_id=r.user_id and a.status in ('accepted','picked_up'))
      and not exists (select 1 from assignments a where a.rider_id=r.user_id and a.order_id=$2 and a.status in ('declined','released'))`,
    [o.zone_id, o.id, o.customer_id])).rows.map(r => r.user_id as string)
  for (const r of riders) {
    await q.query(`insert into assignments(order_id,rider_id,round,expires_at) values ($1,$2,$3, now() + $4 * interval '1 second')`, [o.id, r, round, s.offer_seconds])
    fx.push({ kind: 'notify', userId: r, title: 'New delivery offer', body: `Accept within ${s.offer_seconds} seconds.`, url: '/rider', orderId: o.id })
  }
  await q.query(`update orders set dispatch_round=$2, offer_expires_at = now() + $3 * interval '1 second' where id=$1`, [o.id, round, s.offer_seconds])
  fx.push({ kind: 'event', userIds: riders, topic: 'offer', id: o.id })
}
/** Called by the job loop for orders whose offer window has passed. */
export async function advanceDispatch(orderId: string) {
  await run(async (q, fx) => {
    const o = await lockOrder(q, orderId)
    if (o.dispatch_state !== 'offering' || (o.offer_expires_at && o.offer_expires_at > new Date())) return
    if (o.dispatch_round >= (await getSettings(q)).offer_rounds) {
      await q.query(`update assignments set status='expired' where order_id=$1 and status='offered'`, [o.id])
      await q.query(`update orders set dispatch_state='manual', offer_expires_at=null where id=$1`, [o.id])
      for (const a of await adminIds(q)) fx.push({ kind: 'notify', userId: a, title: `No rider for ${o.code}`, body: 'Assign a rider by hand.', url: '/admin/orders', orderId: o.id })
      fx.push({ kind: 'event', userIds: await watchers(q, o), topic: 'order', id: o.id })
    } else await offerRound(q, fx, o)
  })
}
/** Atomic claim: the order row is locked, and a unique index backs it up. */
export async function acceptOffer(riderId: string, assignmentId: string) {
  return run(async (q, fx) => {
    const head = (await q.query('select order_id from assignments where id=$1 and rider_id=$2', [assignmentId, riderId])).rows[0]
    if (!head) throw notFound('Offer not found.')
    const o = await lockOrder(q, head.order_id)
    const a = (await q.query('select * from assignments where id=$1 for update', [assignmentId])).rows[0]
    if (o.dispatch_state === 'assigned') throw conflict('Another rider took this order.', 'taken')
    if (a.status !== 'offered' || a.expires_at < new Date() || o.dispatch_state !== 'offering') throw conflict('This offer has expired.', 'expired')
    const ok = (await q.query(`select 1 from riders r join users u on u.id=r.user_id where r.user_id=$1 and r.status='approved' and r.online and u.status='active'`, [riderId])).rows[0]
    if (!ok) throw forbidden('Go online to accept offers.')
    const busy = (await q.query(`select 1 from assignments where rider_id=$1 and status in ('accepted','picked_up')`, [riderId])).rows[0]
    if (busy) throw conflict('Finish your current delivery first.')
    await claim(q, fx, o, a.id)
    return o.id as string
  })
}
async function claim(q: Q, fx: Fx, o: any, assignmentId: string) {
  const others = (await q.query(`update assignments set status='expired' where order_id=$1 and status='offered' and id<>$2 returning rider_id`, [o.id, assignmentId])).rows.map(r => r.rider_id)
  await q.query(`update assignments set status='accepted', accepted_at=now() where id=$1`, [assignmentId])
  await q.query(`update orders set dispatch_state='assigned', offer_expires_at=null where id=$1`, [o.id])
  fx.push({ kind: 'event', userIds: others, topic: 'offer', id: o.id })
  fx.push({ kind: 'event', userIds: await watchers(q, o), topic: 'order', id: o.id })
}
export async function declineOffer(riderId: string, assignmentId: string) {
  await run(async q => {
    const r = await q.query(`update assignments set status='declined' where id=$1 and rider_id=$2 and status='offered' returning id`, [assignmentId, riderId])
    if (!r.rows.length) throw conflict('This offer has expired.')
  })
}
export async function manualAssign(adminId: string, orderId: string, riderId: string) {
  await run(async (q, fx) => {
    const o = await lockOrder(q, orderId)
    if (!['accepted', 'preparing', 'ready'].includes(o.status) || o.dispatch_state === 'assigned') throw conflict('This order does not need a rider right now.')
    if (riderId === o.customer_id) throw bad('A rider cannot deliver their own order.')
    const r = (await q.query(`select 1 from riders where user_id=$1 and status='approved'`, [riderId])).rows[0]
    if (!r) throw bad('Choose an approved rider.')
    const busy = (await q.query(`select 1 from assignments where rider_id=$1 and status in ('accepted','picked_up')`, [riderId])).rows[0]
    if (busy) throw conflict('That rider already has a delivery.')
    const a = (await q.query('insert into assignments(order_id,rider_id) values ($1,$2) returning id', [orderId, riderId])).rows[0]
    await claim(q, fx, o, a.id)
    await audit(q, adminId, 'dispatch.manual', orderId, { riderId })
    fx.push({ kind: 'notify', userId: riderId, title: `You have been assigned ${o.code}`, body: 'Open the app for pickup details.', url: '/rider', orderId })
  })
}
/** Rider gives the order back before pickup (or an admin takes it back). The search starts again. */
export async function releaseAssignment(who: { id: string; admin: boolean }, orderId: string, note: string) {
  await run(async (q, fx) => {
    const o = await lockOrder(q, orderId)
    const a = (await q.query(`select * from assignments where order_id=$1 and status='accepted' ${who.admin ? '' : 'and rider_id=$2'} for update`, who.admin ? [orderId] : [orderId, who.id])).rows[0]
    if (!a) throw conflict('This delivery cannot be released now. Contact support.')
    await q.query(`update assignments set status='released' where id=$1`, [a.id])
    await audit(q, who.id, 'dispatch.released', orderId, { rider: a.rider_id, note })
    fx.push({ kind: 'event', userIds: [a.rider_id], topic: 'order', id: o.id })
    await startDispatch(q, fx, o)
    fx.push({ kind: 'event', userIds: await watchers(q, o), topic: 'order', id: o.id })
  })
}
export async function cancelAssignments(q: Q, fx: Fx, o: any) {
  const r = (await q.query(`update assignments set status='cancelled' where order_id=$1 and status in ('offered','accepted','picked_up') returning rider_id`, [o.id])).rows
  await q.query(`update orders set dispatch_state='none', offer_expires_at=null where id=$1`, [o.id])
  for (const x of r) fx.push({ kind: 'notify', userId: x.rider_id, title: `Order ${o.code} cancelled`, body: 'You no longer need to deliver this order.', url: '/rider', orderId: o.id })
}
export async function pickUp(riderId: string, orderId: string) {
  await run(async (q, fx) => {
    const o = await lockOrder(q, orderId)
    const a = (await q.query(`select * from assignments where order_id=$1 and rider_id=$2 and status='accepted' for update`, [orderId, riderId])).rows[0]
    if (!a) throw forbidden()
    await transition(q, fx, o, 'picked_up', { id: riderId, role: 'rider' })
    await q.query(`update assignments set status='picked_up', picked_up_at=now() where id=$1`, [a.id])
  })
}
export async function deliver(riderId: string, orderId: string, pin: string): Promise<void> {
  // Wrong attempts must be saved even though the request fails, so the result is returned, not thrown, inside the transaction.
  const result = await run(async (q, fx) => {
    const o = await lockOrder(q, orderId)
    const a = (await q.query(`select * from assignments where order_id=$1 and rider_id=$2 and status='picked_up' for update`, [orderId, riderId])).rows[0]
    if (!a) throw forbidden()
    const s = (await q.query('select * from order_secrets where order_id=$1 for update', [orderId])).rows[0]
    if (s.attempts >= 5) return 'locked'
    if (!safeEqual(s.pin, pin)) {
      await q.query('update order_secrets set attempts=attempts+1 where order_id=$1', [orderId])
      if (s.attempts + 1 >= 5) for (const x of await adminIds(q))
        fx.push({ kind: 'notify', userId: x, title: `Delivery PIN locked (${o.code})`, body: 'The rider entered a wrong PIN five times. Call the customer.', url: '/admin/orders', orderId })
      return s.attempts + 1 >= 5 ? 'locked' : 'wrong'
    }
    await finish(q, fx, o, a, { id: riderId, role: 'rider' }, 'Customer PIN confirmed')
    return 'ok'
  })
  if (result === 'locked') throw conflict('Too many wrong PINs. Support has been told and will help you finish this delivery.', 'pin_locked')
  if (result === 'wrong') throw bad('That PIN is not right. Ask the customer to check their order page.', 'pin_wrong')
}
/** Approved proof other than the PIN: an administrator confirms, with a reason that is audited. */
export async function adminDeliver(adminId: string, orderId: string, note: string) {
  if (note.trim().length < 5) throw bad('Say how delivery was confirmed.')
  await run(async (q, fx) => {
    const o = await lockOrder(q, orderId)
    const a = (await q.query(`select * from assignments where order_id=$1 and status='picked_up' for update`, [orderId])).rows[0]
    if (!a) throw conflict('This order is not out for delivery.')
    await finish(q, fx, o, a, { id: adminId, role: 'admin' }, note)
    await audit(q, adminId, 'order.delivered_override', orderId, { note })
  })
}
async function finish(q: Q, fx: Fx, o: any, a: any, who: any, note: string) {
  await transition(q, fx, o, 'delivered', who, note)
  await q.query(`update assignments set status='delivered', delivered_at=now() where id=$1`, [a.id])
  await postDelivery(q, o, a.rider_id)
}
export async function setOnline(riderId: string, online: boolean) {
  await run(async q => {
    const r = await q.query(`update riders set online=$2, last_seen_at=now() where user_id=$1 and status='approved' returning user_id`, [riderId, online])
    if (!r.rows.length) throw forbidden('Your rider profile is not approved yet.')
    if (!online) await q.query(`update assignments set status='expired' where rider_id=$1 and status='offered'`, [riderId])
  })
}
/** Location is stored only while the rider is carrying an order; otherwise only the latest point is kept. */
export async function saveLocation(riderId: string, p: { lat: number; lng: number; accuracy?: number }) {
  await run(async (q, fx) => {
    await q.query(`update riders set last_lat=$2, last_lng=$3, last_seen_at=now() where user_id=$1`, [riderId, p.lat, p.lng])
    const a = (await q.query(`select a.id, a.status, o.id as oid, o.customer_id from assignments a join orders o on o.id=a.order_id where a.rider_id=$1 and a.status in ('accepted','picked_up')`, [riderId])).rows[0]
    if (!a) return
    await q.query('insert into rider_locations(assignment_id,lat,lng,accuracy) values ($1,$2,$3,$4)', [a.id, p.lat, p.lng, p.accuracy ?? null])
    if (a.status === 'picked_up') fx.push({ kind: 'event', userIds: [a.customer_id], topic: 'location', id: a.oid })
  })
}
