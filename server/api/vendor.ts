import { Hono } from 'hono'
import { adminIds, db, run } from '../context.ts'
import { bad, conflict, notFound, token } from '../util.ts'
import { CUISINES, normalisePhone } from '../../shared/domain.ts'
import { vendorAct } from '../services/orders.ts'
import { owed } from '../services/ledger.ts'
import { saveImage } from '../storage.ts'
import { orderDetail } from './orderView.ts'
import { body, id, lat, limit, lng, member, money, str, uuid, verified, viewer, z, type Env } from './http.ts'

export const vendor = new Hono<Env>()
const cuisines = z.array(z.enum(CUISINES)).max(5)
export const slugify = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'kitchen'

vendor.post('/apply', async c => {
  const m = verified(c)
  await limit(c, 'vendor-apply', 5, 3600, m.id)
  const b = await body(c, z.object({ name: str(80, 2), description: str(300), phone: str(20), address: str(200, 3), permit_no: str(60), lat, lng, cuisines }))
  const phone = normalisePhone(b.phone)
  if (!phone) throw bad('Enter a Ghana phone number.')
  const vid = await run(async (q, fx) => {
    const v = (await q.query('insert into vendors(name,slug,description,phone,address,permit_no,lat,lng,cuisines) values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id',
      [b.name, `${slugify(b.name)}-${token(3).toLowerCase().replace(/[^a-z0-9]/g, '0')}`, b.description, phone, b.address, b.permit_no, b.lat, b.lng, b.cuisines])).rows[0]
    await q.query(`insert into vendor_members values ($1,$2,'owner')`, [v.id, m.id])
    for (const a of await adminIds(q)) fx.push({ kind: 'notify', userId: a, title: 'Restaurant application', body: b.name, url: '/admin/vendors' })
    return v.id
  })
  return c.json({ id: vid })
})
vendor.get('/mine', async c => {
  const m = verified(c)
  return c.json(await db().asUser(viewer(m), async q => (await q.query('select v.id,v.name,v.slug,v.status,v.accepting from vendors v join vendor_members x on x.vendor_id=v.id where x.user_id=$1 order by v.name', [m.id])).rows))
})
vendor.get('/:vid', async c => {
  const vid = id(c, 'vid'), m = member(c, vid)
  return c.json(await db().asUser(viewer(m), async q => ({
    ...(await q.query('select * from vendors where id=$1', [vid])).rows[0],
    hours: (await q.query('select dow,open_min,close_min from vendor_hours where vendor_id=$1 order by dow', [vid])).rows,
    categories: (await q.query('select id,name,sort from categories where vendor_id=$1 order by sort,name', [vid])).rows,
    items: (await q.query('select * from menu_items where vendor_id=$1 and not archived order by created_at', [vid])).rows,
    payout: (await q.query(`select network,number,holder from payout_accounts where party='vendor' and party_id=$1`, [vid])).rows[0] ?? null,
  })))
})
vendor.put('/:vid', async c => {
  const vid = id(c, 'vid'); member(c, vid)
  const b = await body(c, z.object({ description: str(300), phone: str(20), address: str(200, 3), cuisines, cover_url: str(400).nullable(), prep_minutes: z.number().int().min(5).max(180), min_order: money }))
  const phone = normalisePhone(b.phone)
  if (!phone) throw bad('Enter a Ghana phone number.')
  await db().query('update vendors set description=$2,phone=$3,address=$4,cuisines=$5,cover_url=$6,prep_minutes=$7,min_order=$8 where id=$1', [vid, b.description, phone, b.address, b.cuisines, b.cover_url, b.prep_minutes, b.min_order])
  return c.json({ ok: true })
})
vendor.put('/:vid/accepting', async c => {
  const vid = id(c, 'vid'); member(c, vid)
  const { accepting } = await body(c, z.object({ accepting: z.boolean() }))
  const r = await db().query(`update vendors set accepting=$2 where id=$1 and status='approved' returning id`, [vid, accepting])
  if (!r.rows[0]) throw conflict('Your restaurant must be approved before it can open.')
  return c.json({ ok: true })
})
vendor.put('/:vid/hours', async c => {
  const vid = id(c, 'vid'); member(c, vid)
  const b = await body(c, z.array(z.object({ dow: z.number().int().min(0).max(6), open_min: z.number().int().min(0).max(1439), close_min: z.number().int().min(0).max(1440) })).max(7))
  if (new Set(b.map(h => h.dow)).size !== b.length) throw bad('Each day can appear once.')
  await run(async q => {
    await q.query('delete from vendor_hours where vendor_id=$1', [vid])
    for (const h of b) await q.query('insert into vendor_hours values ($1,$2,$3,$4)', [vid, h.dow, h.open_min, h.close_min])
  })
  return c.json({ ok: true })
})
vendor.put('/:vid/payout', async c => {
  const vid = id(c, 'vid'), m = member(c, vid)
  const owner = (await db().query(`select 1 from vendor_members where vendor_id=$1 and user_id=$2 and role='owner'`, [vid, m.id])).rows[0]
  if (!owner) throw bad('Only the owner can change payout details.')
  const b = await body(c, Payout)
  const number = normalisePhone(b.number)
  if (!number) throw bad('Enter a Ghana mobile money number.')
  await run(async (q, fx) => {
    await q.query(`insert into payout_accounts(party,party_id,network,number,holder) values ('vendor',$1,$2,$3,$4) on conflict (party,party_id) do update set network=$2,number=$3,holder=$4,updated_at=now()`, [vid, b.network, number, b.holder])
    await q.query(`insert into audit_logs(actor_id,action,target) values ($1,'payout.changed',$2)`, [m.id, vid])
    for (const a of await adminIds(q, ['admin_super', 'admin_finance'])) fx.push({ kind: 'notify', userId: a, title: 'Payout details changed', body: 'A restaurant changed its Mobile Money account. Confirm by phone before paying.', url: '/admin/money' })
  })
  return c.json({ ok: true })
})
export const Payout = z.object({ network: z.enum(['MTN', 'Telecel', 'AirtelTigo']), number: str(20), holder: str(80, 2) })

// ---- Menu ----
vendor.post('/:vid/categories', async c => {
  const vid = id(c, 'vid'); member(c, vid)
  const b = await body(c, z.object({ name: str(40, 1) }))
  return c.json((await db().query(`insert into categories(vendor_id,name,sort) values ($1,$2,(select count(*) from categories where vendor_id=$1)) on conflict (vendor_id,name) do update set name=excluded.name returning id,name`, [vid, b.name])).rows[0])
})
vendor.delete('/:vid/categories/:id', async c => {
  const vid = id(c, 'vid'); member(c, vid)
  await db().query('delete from categories where id=$1 and vendor_id=$2', [id(c), vid])
  return c.json({ ok: true })
})
const Item = z.object({ name: str(80, 2), description: str(300), price: money.min(50, 'Enter a price.'), category_id: uuid.nullable(), image_url: str(400).nullable(), available: z.boolean(), stock: z.number().int().min(0).max(100000).nullable() })
async function ownCategory(vid: string, cid: string | null) {
  if (cid && !(await db().query('select 1 from categories where id=$1 and vendor_id=$2', [cid, vid])).rows[0]) throw bad('Choose one of your own categories.')
}
vendor.post('/:vid/items', async c => {
  const vid = id(c, 'vid'); member(c, vid)
  const b = await body(c, Item)
  await ownCategory(vid, b.category_id)
  return c.json((await db().query('insert into menu_items(vendor_id,name,description,price,category_id,image_url,available,stock) values ($1,$2,$3,$4,$5,$6,$7,$8) returning *', [vid, b.name, b.description, b.price, b.category_id, b.image_url, b.available, b.stock])).rows[0])
})
vendor.put('/:vid/items/:id', async c => {
  const vid = id(c, 'vid'); member(c, vid)
  const b = await body(c, Item)
  await ownCategory(vid, b.category_id)
  const r = await db().query('update menu_items set name=$3,description=$4,price=$5,category_id=$6,image_url=$7,available=$8,stock=$9 where id=$1 and vendor_id=$2 returning *', [id(c), vid, b.name, b.description, b.price, b.category_id, b.image_url, b.available, b.stock])
  if (!r.rows[0]) throw notFound()
  return c.json(r.rows[0])
})
vendor.patch('/:vid/items/:id', async c => {
  const vid = id(c, 'vid'); member(c, vid)
  const b = await body(c, z.object({ available: z.boolean() }))
  const r = await db().query('update menu_items set available=$3 where id=$1 and vendor_id=$2 returning id', [id(c), vid, b.available])
  if (!r.rows[0]) throw notFound()
  return c.json({ ok: true })
})
vendor.delete('/:vid/items/:id', async c => {
  const vid = id(c, 'vid'); member(c, vid)
  await db().query('update menu_items set archived=true, available=false where id=$1 and vendor_id=$2', [id(c), vid])
  return c.json({ ok: true })
})
vendor.post('/:vid/images', async c => {
  const vid = id(c, 'vid'); member(c, vid)
  await limit(c, 'upload', 60, 3600, vid)
  return c.json({ url: await saveImage(new Uint8Array(await c.req.arrayBuffer())) })
})

// ---- Orders and money ----
vendor.get('/:vid/orders', async c => {
  const vid = id(c, 'vid'), m = member(c, vid)
  const done = c.req.query('done') === '1'
  return c.json(await db().asUser(viewer(m), async q => (await q.query(`select o.id,o.code,o.status,o.subtotal,o.vendor_payable,o.note,o.paid_at,o.accepted_at,o.promised_at,o.dispatch_state,
      (select json_agg(json_build_object('name',i.name,'qty',i.qty,'note',i.note)) from order_items i where i.order_id=o.id) as items
    from orders o where vendor_id=$1 and paid_at is not null and status ${done ? `in ('picked_up','delivered','rejected','cancelled','refunded') order by paid_at desc limit 60` : `in ('paid','accepted','preparing','ready') order by paid_at`}`, [vid])).rows))
})
vendor.get('/:vid/orders/:id', async c => { const m = member(c, id(c, 'vid')); return c.json(await orderDetail(viewer(m), id(c))) })
vendor.post('/:vid/orders/:id/:action', async c => {
  const m = member(c, id(c, 'vid'))
  const action = z.enum(['accept', 'reject', 'preparing', 'ready']).safeParse(c.req.param('action'))
  if (!action.success) throw notFound()
  const b = await c.req.json().catch(() => ({}))
  await vendorAct(m.id, id(c), action.data, String(b.note ?? '').slice(0, 200))
  return c.json({ ok: true })
})
vendor.get('/:vid/earnings', async c => {
  const vid = id(c, 'vid'), m = member(c, vid)
  const owedNow = await owed(db(), 'vendor', vid)
  return c.json(await db().asUser(viewer(m), async q => ({
    owed: owedNow,
    days: (await q.query(`select delivered_at::date::text as day, count(*)::int as orders, sum(vendor_payable)::int as earned from orders where vendor_id=$1 and status='delivered' and delivered_at > now() - interval '30 days' group by 1 order by 1 desc`, [vid])).rows,
    settlements: (await q.query(`select id,amount,status,external_ref,created_at,paid_at from settlements where party='vendor' and party_id=$1 order by created_at desc limit 30`, [vid])).rows,
  })))
})
