import { Hono } from 'hono'
import { db, run } from '../context.ts'
import { bad, conflict, notFound } from '../util.ts'
import { distanceM, isOpenAt } from '../../shared/domain.ts'
import { cancelOrder, createOrder, price } from '../services/orders.ts'
import { confirmPayment, startPayment } from '../services/checkout.ts'
import { adminIds } from '../context.ts'
import { orderDetail } from './orderView.ts'
import { body, id, lat, limit, lng, me, money, str, uuid, verified, viewer, z, type Env } from './http.ts'

export const customer = new Hono<Env>()

// ---- Public catalogue ----
customer.get('/catalogue', async c => {
  const qs = (c.req.query('q') ?? '').trim().slice(0, 60).toLowerCase()
  const la = Number(c.req.query('lat')), ln = Number(c.req.query('lng'))
  const here = c.req.query('lat') && Number.isFinite(la) && Number.isFinite(ln) ? { la, ln } : null
  const out = await db().asUser({ id: null }, async q => {
    const vendors = (await q.query(`select v.id, v.name, v.slug, v.description, v.cover_url, v.cuisines, v.lat, v.lng, v.accepting, v.prep_minutes, v.min_order, v.zone_id,
        z.name as zone, z.base_fee, z.per_km_fee, z.radius_m, z.center_lat, z.center_lng,
        (select round(avg(rating),1)::float8 from reviews r where r.vendor_id=v.id) as rating, (select count(*)::int from reviews r where r.vendor_id=v.id) as reviews,
        (select coalesce(json_agg(json_build_object('dow',dow,'open_min',open_min,'close_min',close_min)),'[]') from vendor_hours h where h.vendor_id=v.id) as hours,
        (select coalesce(json_agg(x),'[]') from (select id, name, price, image_url from menu_items m where m.vendor_id=v.id and m.available and not m.archived and (m.stock is null or m.stock>0)
           and ($1 = '' or lower(m.name) like '%'||$1||'%') order by m.created_at limit 4) x) as hits
      from vendors v join zones z on z.id=v.zone_id where v.status='approved' and z.active`, [qs])).rows as any[]
    const zones = (await q.query('select id, name, center_lat, center_lng, radius_m, base_fee from zones where active order by name')).rows
    return { vendors, zones }
  })
  const now = new Date()
  let list = out.vendors.map(({ hours, base_fee, per_km_fee, radius_m, center_lat, center_lng, ...v }) => {
    const dist = here ? distanceM(here.la, here.ln, v.lat, v.lng) : null
    return {
      ...v, open: v.accepting && isOpenAt(hours, now), distance: dist,
      inZone: here ? distanceM(here.la, here.ln, center_lat, center_lng) <= radius_m : null,
      fee: dist === null ? base_fee : base_fee + Math.ceil((per_km_fee * dist) / 1000 / 50) * 50, feeExact: dist !== null,
      eta: v.prep_minutes + 10 + Math.ceil((dist ?? 1500) / 250),
    }
  })
  if (qs) list = list.filter(v => v.hits.length || v.name.toLowerCase().includes(qs) || v.cuisines.some((x: string) => x.toLowerCase().includes(qs)))
  if (here) list = list.filter(v => v.inZone)
  list.sort((a, b) => Number(b.open) - Number(a.open) || (a.distance ?? 0) - (b.distance ?? 0) || (b.rating ?? 0) - (a.rating ?? 0))
  return c.json({ vendors: list, zones: out.zones })
})
customer.get('/catalogue/:slug', async c => {
  const v = await db().asUser({ id: null }, async q => {
    const v = (await q.query(`select v.id,v.name,v.slug,v.description,v.address,v.lat,v.lng,v.cuisines,v.cover_url,v.accepting,v.prep_minutes,v.min_order,v.phone, z.base_fee, z.per_km_fee
      from vendors v join zones z on z.id=v.zone_id where v.slug=$1 and v.status='approved'`, [c.req.param('slug')])).rows[0]
    if (!v) throw notFound('That restaurant is not available.')
    const hours = (await q.query('select dow,open_min,close_min from vendor_hours where vendor_id=$1 order by dow', [v.id])).rows as any[]
    return {
      ...v, hours, open: v.accepting && isOpenAt(hours, new Date()),
      categories: (await q.query('select id,name from categories where vendor_id=$1 order by sort, name', [v.id])).rows,
      items: (await q.query('select id,category_id,name,description,price,image_url,available,stock from menu_items where vendor_id=$1 and not archived order by created_at', [v.id])).rows,
      rating: (await q.query('select round(avg(rating),1)::float8 as avg, count(*)::int as n from reviews where vendor_id=$1', [v.id])).rows[0],
      reviews: (await q.query(`select rating, comment, created_at from reviews where vendor_id=$1 and comment<>'' order by created_at desc limit 10`, [v.id])).rows,
    }
  })
  return c.json(v)
})

// ---- Addresses ----
const Address = z.object({ label: str(30, 1), line: str(160, 3), landmark: str(120), digital_address: str(20), notes: str(200), lat, lng })
customer.get('/addresses', async c => c.json(await db().asUser(viewer(me(c)), async q => (await q.query('select * from addresses order by created_at desc')).rows)))
customer.post('/addresses', async c => {
  const m = me(c), b = await body(c, Address)
  const n = (await db().query('select count(*)::int as n from addresses where user_id=$1', [m.id])).rows[0].n
  if (n >= 20) throw bad('You can save up to 20 addresses.')
  return c.json((await db().query('insert into addresses(user_id,label,line,landmark,digital_address,notes,lat,lng) values ($1,$2,$3,$4,$5,$6,$7,$8) returning *',
    [m.id, b.label, b.line, b.landmark, b.digital_address, b.notes, b.lat, b.lng])).rows[0])
})
customer.put('/addresses/:id', async c => {
  const m = me(c), b = await body(c, Address)
  const r = await db().query('update addresses set label=$3,line=$4,landmark=$5,digital_address=$6,notes=$7,lat=$8,lng=$9 where id=$1 and user_id=$2 returning *',
    [id(c), m.id, b.label, b.line, b.landmark, b.digital_address, b.notes, b.lat, b.lng])
  if (!r.rows[0]) throw notFound()
  return c.json(r.rows[0])
})
customer.delete('/addresses/:id', async c => {
  await db().query('delete from addresses where id=$1 and user_id=$2', [id(c), me(c).id])
  return c.json({ ok: true })
})

// ---- Checkout ----
const Cart = z.object({ vendorId: uuid, addressId: uuid, lines: z.array(z.object({ itemId: uuid, qty: z.number().int().min(1).max(50), note: str(140).optional() })).min(1).max(40) })
customer.post('/quote', async c => {
  const m = me(c), b = await body(c, Cart)
  const p = await price(db(), m.id, b.vendorId, b.lines, b.addressId)
  const { commission: _c, vendor_payable: _v, rider_payable: _r, ...fees } = p.fees
  return c.json({ ...fees, items: p.items.map(({ limited: _, ...i }) => i), distance: p.distance, etaMinutes: p.etaMinutes, taxNote: p.taxNote })
})
customer.post('/orders', async c => {
  const m = verified(c)
  await limit(c, 'order', 20, 600, m.id)
  const b = await body(c, Cart.extend({ note: str(300), idempotencyKey: z.string().min(16).max(64), expectedTotal: money }))
  return c.json({ id: await createOrder(m, b) })
})
customer.post('/orders/:id/pay', async c => {
  const m = verified(c)
  await limit(c, 'pay', 20, 600, m.id)
  return c.json(await startPayment(m, id(c)))
})
/** Browser came back from checkout. The redirect itself proves nothing, so ask the provider. */
customer.post('/orders/:id/check-payment', async c => {
  const m = me(c), oid = id(c)
  await limit(c, 'check', 60, 300, m.id)
  const p = (await db().asUser(viewer(m), q => q.query(`select reference, status from payments where order_id=$1 order by (status='success') desc, created_at desc limit 1`, [oid]))).rows[0]
  if (!p) throw notFound('No payment found.')
  return c.json({ status: await confirmPayment(p.reference) })
})
customer.get('/orders', async c => {
  const m = me(c)
  return c.json(await db().asUser(viewer(m), async q => (await q.query(`select o.id,o.code,o.status,o.total,o.created_at,o.promised_at,v.name as vendor,v.slug,
      (select string_agg(i.qty||' x '||i.name, ', ') from order_items i where i.order_id=o.id) as summary,
      exists(select 1 from reviews r where r.order_id=o.id) as reviewed
    from orders o left join vendors v on v.id=o.vendor_id where o.customer_id=$1 order by o.created_at desc limit 50`, [m.id])).rows))
})
customer.get('/orders/:id', async c => c.json(await orderDetail(viewer(me(c)), id(c))))
customer.post('/orders/:id/cancel', async c => {
  const m = me(c), b = await body(c, z.object({ reason: str(200) }))
  await cancelOrder({ id: m.id, role: 'customer' }, id(c), b.reason || 'Cancelled by customer')
  return c.json({ ok: true })
})
customer.post('/orders/:id/review', async c => {
  const m = me(c), oid = id(c), b = await body(c, z.object({ rating: z.number().int().min(1).max(5), comment: str(400) }))
  const o = (await db().query(`select vendor_id from orders where id=$1 and customer_id=$2 and status='delivered'`, [oid, m.id])).rows[0]
  if (!o) throw conflict('You can rate an order once it has been delivered.')
  await db().query('insert into reviews(order_id,vendor_id,customer_id,rating,comment) values ($1,$2,$3,$4,$5) on conflict (order_id) do update set rating=$4, comment=$5', [oid, o.vendor_id, m.id, b.rating, b.comment])
  return c.json({ ok: true })
})

// ---- Notifications and push ----
customer.get('/notifications', async c => c.json(await db().asUser(viewer(me(c)), async q => (await q.query('select id::int as id,title,body,url,read_at,created_at from notifications order by id desc limit 50')).rows)))
customer.post('/notifications/read', async c => {
  await db().query('update notifications set read_at=now() where user_id=$1 and read_at is null', [me(c).id])
  return c.json({ ok: true })
})
customer.post('/push', async c => {
  const m = me(c), b = await body(c, z.object({ endpoint: z.url().max(600).startsWith('https://'), keys: z.object({ p256dh: str(200, 1), auth: str(100, 1) }) }))
  await db().query('insert into push_subscriptions(endpoint,user_id,keys) values ($1,$2,$3) on conflict (endpoint) do update set user_id=$2, keys=$3', [b.endpoint, m.id, JSON.stringify(b.keys)])
  return c.json({ ok: true })
})

// ---- Support ----
customer.get('/support', async c => c.json(await db().asUser(viewer(me(c)), async q => (await q.query(`select s.*, (select o.code from orders o where o.id=s.order_id) as order_code from support_cases s where user_id=$1 order by updated_at desc limit 50`, [me(c).id])).rows)))
customer.post('/support', async c => {
  const m = me(c)
  await limit(c, 'support', 10, 3600, m.id)
  const b = await body(c, z.object({ orderId: uuid.nullable(), subject: str(120, 3), message: str(2000, 3), wantsRefund: z.boolean() }))
  if (b.orderId) {
    const ok = (await db().asUser({ id: m.id }, q => q.query('select 1 from orders where id=$1', [b.orderId]))).rows[0]
    if (!ok) throw notFound('Order not found.')
  }
  const cid = await run(async (q, fx) => {
    const s = (await q.query('insert into support_cases(user_id,order_id,subject,wants_refund) values ($1,$2,$3,$4) returning id', [m.id, b.orderId, b.subject, b.wantsRefund])).rows[0]
    await q.query('insert into support_messages(case_id,author_id,from_staff,body) values ($1,$2,false,$3)', [s.id, m.id, b.message])
    for (const a of await adminIds(q)) fx.push({ kind: 'notify', userId: a, title: 'New support case', body: b.subject, url: '/admin/support' })
    return s.id
  })
  return c.json({ id: cid })
})
customer.get('/support/:id', async c => {
  const cid = id(c)
  return c.json(await db().asUser(viewer(me(c)), async q => {
    const s = (await q.query('select * from support_cases where id=$1', [cid])).rows[0]
    if (!s) throw notFound()
    return { ...s, messages: (await q.query('select id::int as id,from_staff,body,created_at from support_messages where case_id=$1 order by id', [cid])).rows }
  }))
})
customer.post('/support/:id', async c => {
  const m = me(c), cid = id(c), b = await body(c, z.object({ message: str(2000, 1) }))
  await limit(c, 'support-msg', 30, 600, m.id)
  await run(async (q, fx) => {
    const s = (await q.query(`update support_cases set status='open', updated_at=now() where id=$1 and user_id=$2 returning id`, [cid, m.id])).rows[0]
    if (!s) throw notFound()
    await q.query('insert into support_messages(case_id,author_id,from_staff,body) values ($1,$2,false,$3)', [cid, m.id, b.message])
    fx.push({ kind: 'event', userIds: await adminIds(q), topic: 'support', id: cid })
  })
  return c.json({ ok: true })
})
