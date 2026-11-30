import type { Q } from '../db.ts'
import { ACTIVE, canTransition, computeFees, distanceM, isOpenAt, STATUS_LABEL, type Actor, type OrderStatus } from '../../shared/domain.ts'
import { adminIds, getSettings, memberIds, run, type Fx } from '../context.ts'
import { bad, conflict, digits, forbidden, humanCode, notFound } from '../util.ts'
import { requestRefund } from './refunds.ts'
import { startDispatch, cancelAssignments } from './dispatch.ts'

export interface CartLine { itemId: string; qty: number; note?: string }
export interface Who { id: string | null; role: Actor }
export const SYSTEM: Who = { id: null, role: 'system' }

/** Server-side pricing. The browser's prices are never used. */
export async function price(q: Q, customerId: string, vendorId: string, lines: CartLine[], addressId: string, lock = false) {
  const s = await getSettings(q)
  if (s.checkout_paused) throw conflict('Ordering is paused for a moment. Please try again shortly.', 'paused')
  const v = (await q.query(`select v.*, z.base_fee, z.per_km_fee, z.radius_m, z.center_lat, z.center_lng, z.active as zone_active, z.max_active_orders
    from vendors v join zones z on z.id=v.zone_id where v.id=$1 and v.status='approved'`, [vendorId])).rows[0]
  if (!v || !v.zone_active) throw notFound('This restaurant is not available.')
  const hours = (await q.query('select * from vendor_hours where vendor_id=$1', [vendorId])).rows as any[]
  if (!v.accepting || !isOpenAt(hours, new Date())) throw conflict(`${v.name} is closed right now.`, 'closed')
  const a = (await q.query('select * from addresses where id=$1 and user_id=$2', [addressId, customerId])).rows[0]
  if (!a) throw notFound('Choose a delivery address.')
  if (distanceM(a.lat, a.lng, v.center_lat, v.center_lng) > v.radius_m) throw conflict('That address is outside our delivery zone for this restaurant.', 'out_of_zone')
  const active = (await q.query('select count(*)::int as n from orders where zone_id=$1 and status = any($2::text[])', [v.zone_id, ACTIVE])).rows[0].n
  if (active >= v.max_active_orders) throw conflict('All our riders are busy. Please try again in a few minutes.', 'capacity')

  if (!lines.length) throw bad('Your basket is empty.')
  const merged = new Map<string, CartLine>()
  for (const l of lines) {
    const m = merged.get(l.itemId)
    merged.set(l.itemId, m ? { ...m, qty: m.qty + l.qty, note: [m.note, l.note].filter(Boolean).join('; ') } : l)
  }
  const ids = [...merged.keys()].sort()
  const items = (await q.query(`select * from menu_items where id = any($1::uuid[]) and vendor_id=$2 and not archived order by id${lock ? ' for update' : ''}`, [ids, vendorId])).rows as any[]
  if (items.length !== ids.length) throw conflict('Something in your basket is no longer on the menu.', 'item_gone')
  const out = items.map(i => {
    const l = merged.get(i.id)!
    if (!i.available) throw conflict(`${i.name} is sold out.`, 'unavailable')
    if (l.qty > 50) throw bad('Please order 50 or fewer of one item.')
    if (i.stock !== null && i.stock < l.qty) throw conflict(i.stock === 0 ? `${i.name} is sold out.` : `Only ${i.stock} ${i.name} left.`, 'stock')
    return { id: i.id as string, name: i.name as string, unit_price: i.price as number, qty: l.qty, note: l.note ?? '', limited: i.stock !== null }
  })
  const subtotal = out.reduce((n, i) => n + i.unit_price * i.qty, 0)
  if (subtotal < v.min_order) throw conflict(`The minimum order here is GH₵${(v.min_order / 100).toFixed(2)}.`, 'min_order')
  const dist = distanceM(a.lat, a.lng, v.lat, v.lng)
  const fees = computeFees({
    subtotal, distanceM: dist, baseFee: v.base_fee, perKm: v.per_km_fee, commissionBps: v.commission_bps ?? s.commission_bps,
    riderShareBps: s.rider_share_bps, serviceFee: s.service_fee,
  })
  const etaMinutes = v.prep_minutes + 10 + Math.ceil(dist / 250)
  return { vendor: v, address: a, items: out, fees, distance: dist, etaMinutes, taxNote: s.tax_note }
}

export async function createOrder(customer: { id: string; name: string; phone: string }, i: {
  vendorId: string; lines: CartLine[]; addressId: string; note: string; idempotencyKey: string; expectedTotal: number
}) {
  return run(async (q, fx) => {
    const dup = (await q.query('select id from orders where customer_id=$1 and idempotency_key=$2', [customer.id, i.idempotencyKey])).rows[0]
    if (dup) return dup.id as string
    // Serialise capacity checks within a zone so the order cap holds under concurrency.
    await q.query('select z.id from zones z join vendors v on v.zone_id=z.id where v.id=$1 for update of z', [i.vendorId])
    const p = await price(q, customer.id, i.vendorId, i.lines, i.addressId, true)
    if (p.fees.total !== i.expectedTotal) throw conflict('A price changed since you opened checkout. Please review the new total.', 'price_changed')
    const f = p.fees
    const id = (await q.query(`insert into orders(code,customer_id,vendor_id,zone_id,subtotal,delivery_fee,service_fee,discount,tax,total,commission,vendor_payable,rider_payable,distance_m,note,idempotency_key)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) returning id`,
      [humanCode(6), customer.id, i.vendorId, p.vendor.zone_id, f.subtotal, f.delivery_fee, f.service_fee, f.discount, f.tax, f.total,
        f.commission, f.vendor_payable, f.rider_payable, p.distance, i.note, i.idempotencyKey])).rows[0].id as string
    for (const l of p.items) {
      await q.query('insert into order_items(order_id,menu_item_id,name,unit_price,qty,note) values ($1,$2,$3,$4,$5,$6)', [id, l.id, l.name, l.unit_price, l.qty, l.note])
      if (l.limited) await q.query('update menu_items set stock = stock - $2 where id=$1', [l.id, l.qty])
    }
    const a = p.address
    await q.query('insert into order_delivery(order_id,recipient,phone,line,landmark,digital_address,notes,lat,lng) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)',
      [id, customer.name, customer.phone, a.line, a.landmark, a.digital_address, a.notes, a.lat, a.lng])
    await q.query('insert into order_secrets(order_id,pin) values ($1,$2)', [id, digits(4)])
    await q.query(`insert into status_events(order_id,to_status,actor_id,actor_role) values ($1,'pending_payment',$2,'customer')`, [id, customer.id])
    fx.push({ kind: 'event', userIds: [customer.id], topic: 'order', id })
    return id
  })
}

export async function lockOrder(q: Q, id: string) {
  const o = (await q.query('select * from orders where id=$1 for update', [id])).rows[0]
  if (!o) throw notFound('Order not found.')
  return o
}
/** Everyone allowed to know that an order changed. */
export async function watchers(q: Q, o: any): Promise<string[]> {
  const riders = (await q.query(`select rider_id from assignments where order_id=$1 and status in ('accepted','picked_up','delivered')`, [o.id])).rows.map(r => r.rider_id)
  return [o.customer_id, ...(o.paid_at ? await memberIds(q, o.vendor_id) : []), ...riders, ...(await adminIds(q))]
}

const STAMP: Partial<Record<OrderStatus, string>> = { paid: 'paid_at', accepted: 'accepted_at', ready: 'ready_at', picked_up: 'picked_up_at', delivered: 'delivered_at' }
const TELL: Partial<Record<OrderStatus, [string, string]>> = {
  paid: ['Payment received', 'We have sent your order to the restaurant.'],
  accepted: ['Order accepted', 'The restaurant has your order.'],
  ready: ['Order ready', 'Your food is packed and waiting for the rider.'],
  picked_up: ['On the way', 'Your rider has your food. Have your delivery PIN ready.'],
  delivered: ['Delivered', 'Enjoy your meal. Tap to rate it.'],
  rejected: ['Order rejected', 'The restaurant could not take your order. Your refund has been started.'],
  cancelled: ['Order cancelled', 'Your order was cancelled.'],
  refunded: ['Refund completed', 'Your money has been returned to your payment method.'],
}

/** The only way an order's status changes: checks the actor, stamps the time, records the event, tells people. */
export async function transition(q: Q, fx: Fx, o: any, to: OrderStatus, who: Who, note = '') {
  if (!canTransition(o.status, to, who.role))
    throw conflict(`This order is ${STATUS_LABEL[o.status as OrderStatus].toLowerCase()}, so that action is not available.`, 'bad_transition')
  const stamp = STAMP[to] ? `, ${STAMP[to]} = now()` : ''
  const closed = ['delivered', 'rejected', 'cancelled', 'refunded'].includes(to) ? ', closed_at = now()' : ''
  const row = (await q.query(`update orders set status=$2${stamp}${closed} where id=$1 returning *`, [o.id, to])).rows[0]
  await q.query('insert into status_events(order_id,from_status,to_status,actor_id,actor_role,note) values ($1,$2,$3,$4,$5,$6)', [o.id, o.status, to, who.id, who.role, note])
  Object.assign(o, row)
  fx.push({ kind: 'event', userIds: await watchers(q, o), topic: 'order', id: o.id })
  const t = TELL[to]
  if (t && !(to === 'cancelled' && who.role === 'customer'))
    fx.push({ kind: 'notify', userId: o.customer_id, title: `${t[0]} (${o.code})`, body: t[1], url: '/orders/' + o.id, orderId: o.id })
  return o
}

export async function releaseStock(q: Q, o: any) {
  if (o.stock_released) return
  await q.query(`update menu_items m set stock = m.stock + i.qty from order_items i where i.order_id=$1 and i.menu_item_id=m.id and m.stock is not null`, [o.id])
  await q.query('update orders set stock_released=true where id=$1', [o.id])
}

export async function vendorAct(userId: string, orderId: string, action: 'accept' | 'reject' | 'preparing' | 'ready', note: string) {
  return run(async (q, fx) => {
    const o = await lockOrder(q, orderId)
    const m = (await q.query('select 1 from vendor_members m join vendors v on v.id=m.vendor_id where m.vendor_id=$1 and m.user_id=$2', [o.vendor_id, userId])).rows[0]
    if (!m || !o.paid_at) throw forbidden()
    const who: Who = { id: userId, role: 'vendor' }
    if (action === 'accept') {
      await transition(q, fx, o, 'accepted', who)
      await q.query(`update orders set promised_at = now() + ((select prep_minutes from vendors where id=$2) + 10 + ceil(distance_m/250.0)) * interval '1 minute' where id=$1`, [o.id, o.vendor_id])
      await startDispatch(q, fx, o)
    } else if (action === 'reject') {
      if (!note.trim()) throw bad('Tell the customer why you cannot take this order.')
      await transition(q, fx, o, 'rejected', who, note)
      await releaseStock(q, o)
      await requestRefund(q, fx, o, { amount: o.total, reason: 'Restaurant rejected: ' + note, automatic: true })
    } else await transition(q, fx, o, action, who)
    if (action === 'ready') {
      const r = (await q.query(`select rider_id from assignments where order_id=$1 and status='accepted'`, [o.id])).rows[0]
      if (r) fx.push({ kind: 'notify', userId: r.rider_id, title: `Order ${o.code} is ready`, body: 'Collect it from the restaurant.', url: '/rider', orderId: o.id })
    }
  })
}

export async function cancelOrder(who: Who, orderId: string, note: string) {
  return run(async (q, fx) => {
    const o = await lockOrder(q, orderId)
    if (who.role === 'customer' && o.customer_id !== who.id) throw notFound('Order not found.')
    const wasPaid = !!o.paid_at
    const foodMade = ['preparing', 'ready', 'picked_up'].includes(o.status)
    await transition(q, fx, o, 'cancelled', who, note)
    await cancelAssignments(q, fx, o)
    if (!foodMade) await releaseStock(q, o)
    if (wasPaid) {
      for (const u of await memberIds(q, o.vendor_id))
        fx.push({ kind: 'notify', userId: u, title: `Order ${o.code} cancelled`, body: 'Stop preparing this order.', url: '/vendor', orderId: o.id })
      await requestRefund(q, fx, o, { amount: o.total, reason: note || 'Order cancelled', automatic: true, by: who.id })
    }
  })
}
