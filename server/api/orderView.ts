import { db } from '../context.ts'
import type { Viewer } from '../db.ts'
import { notFound } from '../util.ts'

/** One order, as this viewer may see it. Row policies remove whatever they are not allowed: address, PIN, location, payment. */
export async function orderDetail(v: Viewer, orderId: string) {
  return db().asUser(v, async q => {
    const one = async (sql: string, p: any[] = [orderId]) => (await q.query(sql, p)).rows[0] ?? null
    const many = async (sql: string) => (await q.query(sql, [orderId])).rows
    const o = await one(`select o.*, v.name as vendor, v.slug, v.phone as vendor_phone, v.address as vendor_address, v.lat as vendor_lat, v.lng as vendor_lng
      from orders o left join vendors v on v.id=o.vendor_id where o.id=$1`)
    if (!o) throw notFound('Order not found.')
    const customer = o.customer_id === v.id
    const a = await one(`select id, rider_id, status, accepted_at from assignments where order_id=$1 and status in ('accepted','picked_up','delivered')`)
    const loc = a && await one('select lat, lng, accuracy, recorded_at from rider_locations where assignment_id=$1 order by recorded_at desc limit 1', [a.id])
    const { commission, vendor_payable, rider_payable, idempotency_key: _i, stock_released: _s, payment_id: _p, customer_id: _c, ...pub } = o
    const member = await one(`select 1 from vendor_members where vendor_id=$1 and user_id=$2`, [o.vendor_id, v.id])
    return {
      ...pub,
      isCustomer: customer,
      ...(member || v.mfa ? { vendor_payable, commission } : {}),
      ...(a?.rider_id === v.id || v.mfa ? { rider_payable } : {}),
      items: await many('select id,name,unit_price,qty,note from order_items where order_id=$1'),
      delivery: await one('select recipient,phone,line,landmark,digital_address,notes,lat,lng from order_delivery where order_id=$1'),
      pin: customer && !['delivered', 'cancelled', 'rejected', 'refunded'].includes(o.status) ? (await one('select pin from order_secrets where order_id=$1'))?.pin ?? null : null,
      payments: await many('select reference,amount,status,channel,created_at,verified_at from payments where order_id=$1 order by created_at'),
      refunds: await many('select id,amount,reason,status,created_at,completed_at from refunds where order_id=$1 order by created_at'),
      assignment: a && { status: a.status, accepted_at: a.accepted_at },
      location: loc,
      events: await many('select from_status,to_status,actor_role,note,created_at from status_events where order_id=$1 order by id'),
    }
  }).then(async o => {
    // Rider's first name and phone are shared with the customer only while the delivery is live.
    if (o.assignment && ['accepted', 'picked_up'].includes(o.assignment.status) && (o.isCustomer || v.mfa)) {
      const r = (await db().query(`select u.full_name, u.phone, r.vehicle, r.plate from assignments a join riders r on r.user_id=a.rider_id join users u on u.id=r.user_id
        where a.order_id=$1 and a.status in ('accepted','picked_up')`, [orderId])).rows[0]
      return { ...o, rider: r && { name: r.full_name.split(' ')[0], phone: r.phone, vehicle: r.vehicle, plate: r.plate } }
    }
    return { ...o, rider: null }
  })
}
