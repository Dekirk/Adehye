import { Hono } from 'hono'
import { audit, db, getSettings, run } from '../context.ts'
import { bad, conflict, forbidden, notFound } from '../util.ts'
import { cancelOrder } from '../services/orders.ts'
import { adminDeliver, manualAssign, releaseAssignment } from '../services/dispatch.ts'
import { decideRefund, staffRefund } from '../services/refunds.ts'
import { reconcile } from '../services/checkout.ts'
import { owed, postSettlement } from '../services/ledger.ts'
import { orderDetail } from './orderView.ts'
import { admin as need, body, id, lat, lng, money, str, uuid, viewer, z, type Env } from './http.ts'

export const admin = new Hono<Env>()
const OPS = 'admin_ops', FIN = 'admin_finance'

// ---- Overview: the pilot scorecard from SDLC section 09 ----
admin.get('/overview', async c => {
  need(c)
  const days = Math.min(90, Math.max(1, Number(c.req.query('days') ?? 7) || 7))
  const since = `now() - interval '${days} days'`
  const one = async (sql: string) => (await db().query(sql)).rows[0]
  const k = await one(`select count(*) filter (where accepted_at is not null and closed_at is not null)::int as accepted_closed,
      count(*) filter (where accepted_at is not null and status='delivered')::int as delivered,
      count(*) filter (where status='delivered' and delivered_at <= promised_at)::int as on_time,
      count(*) filter (where paid_at is not null)::int as paid,
      count(*) filter (where status in ('rejected','cancelled','refunded') and paid_at is not null)::int as failed,
      coalesce(sum(total) filter (where status='delivered'),0)::int as gmv,
      coalesce(avg(extract(epoch from delivered_at-paid_at)/60) filter (where status='delivered'),0)::int as avg_minutes
    from orders where created_at > ${since}`)
  const contribution = await one(`select coalesce(-sum(amount) filter (where account in ('commission','delivery_margin','service_fee','processing_fee','refund_expense')),0)::int as n from ledger_entries where created_at > ${since}`)
  const live = (await db().query(`select status, count(*)::int as n from orders where status in ('paid','accepted','preparing','ready','picked_up') group by status`)).rows
  const queue = await one(`select (select count(*) from vendors where status='pending')::int as vendors, (select count(*) from riders where status='pending')::int as riders,
    (select count(*) from refunds where status in ('requested','failed'))::int as refunds, (select count(*) from support_cases where status='open')::int as support,
    (select count(*) from orders where dispatch_state='manual' and status in ('accepted','preparing','ready'))::int as dispatch,
    (select count(*) from payments where status='mismatch')::int as mismatches, (select count(*) from riders where online and status='approved')::int as riders_online`)
  const daily = (await db().query(`select d::date::text as day, (select count(*)::int from orders o where o.status='delivered' and o.delivered_at::date=d::date) as delivered
    from generate_series(current_date - ${days - 1}, current_date, interval '1 day') d`)).rows
  return c.json({ days, kpi: k, contribution: contribution.n, live, queue, daily })
})

// ---- Orders ----
admin.get('/orders', async c => {
  need(c)
  const f = c.req.query('filter') ?? 'live', s = (c.req.query('q') ?? '').trim().toUpperCase()
  const where = s ? 'o.code = $1' : `$1 = '' and ` + (f === 'live' ? `o.status in ('paid','accepted','preparing','ready','picked_up')` : f === 'manual' ? `o.dispatch_state='manual' and o.status in ('accepted','preparing','ready')` : 'true')
  return c.json((await db().query(`select o.id,o.code,o.status,o.total,o.created_at,o.paid_at,o.promised_at,o.dispatch_state,o.zone_id,v.name as vendor,
      (select u.full_name from assignments a join users u on u.id=a.rider_id where a.order_id=o.id and a.status in ('accepted','picked_up','delivered')) as rider
    from orders o join vendors v on v.id=o.vendor_id where ${where} order by o.created_at desc limit 100`, [s])).rows)
})
admin.get('/orders/:id', async c => {
  const m = need(c), oid = id(c)
  const o = await orderDetail(viewer(m), oid)
  const cu = (await db().query('select u.full_name,u.phone,u.email from orders o join users u on u.id=o.customer_id where o.id=$1', [oid])).rows[0]
  const ledger = (await db().query('select kind,account,amount,created_at from ledger_entries where order_id=$1 order by id', [oid])).rows
  return c.json({ ...o, customer: cu, ledger })
})
admin.post('/orders/:id/cancel', async c => {
  const m = need(c, OPS), oid = id(c), b = await body(c, z.object({ reason: str(200, 5) }))
  await cancelOrder({ id: m.id, role: 'admin' }, oid, b.reason)
  await audit(db(), m.id, 'order.cancelled', oid, { reason: b.reason })
  return c.json({ ok: true })
})
admin.post('/orders/:id/assign', async c => { const m = need(c, OPS); await manualAssign(m.id, id(c), (await body(c, z.object({ riderId: uuid }))).riderId); return c.json({ ok: true }) })
admin.post('/orders/:id/unassign', async c => { const m = need(c, OPS); await releaseAssignment({ id: m.id, admin: true }, id(c), (await body(c, z.object({ reason: str(200, 3) }))).reason); return c.json({ ok: true }) })
admin.post('/orders/:id/deliver', async c => { const m = need(c, OPS); await adminDeliver(m.id, id(c), (await body(c, z.object({ note: str(300, 5) }))).note); return c.json({ ok: true }) })
admin.post('/orders/:id/refund', async c => {
  const m = need(c, OPS, FIN)
  const r = await staffRefund(m.id, id(c), await body(c, z.object({ amount: money.min(1), reason: str(300, 5), chargeTo: z.enum(['platform', 'vendor']) })))
  return c.json({ id: r.id })
})

// ---- Vendors ----
admin.get('/vendors', async c => { need(c); return c.json((await db().query(`select v.*, z.name as zone, (select u.full_name||' '||u.phone from vendor_members m join users u on u.id=m.user_id where m.vendor_id=v.id and m.role='owner' limit 1) as owner from vendors v left join zones z on z.id=v.zone_id order by (v.status='pending') desc, v.name`)).rows) })
admin.put('/vendors/:id', async c => {
  const m = need(c, OPS), vid = id(c)
  const b = await body(c, z.object({ status: z.enum(['pending', 'approved', 'suspended', 'rejected']), zone_id: uuid.nullable(), commission_bps: z.number().int().min(0).max(5000).nullable() }))
  await run(async (q, fx) => {
    const v = (await q.query('select * from vendors where id=$1 for update', [vid])).rows[0]
    if (!v) throw notFound()
    if (b.status === 'approved' && !b.zone_id) throw bad('Choose a delivery zone before approving.')
    await q.query(`update vendors set status=$2, zone_id=$3, commission_bps=$4, accepting = accepting and $2='approved' where id=$1`, [vid, b.status, b.zone_id, b.commission_bps])
    await audit(q, m.id, 'vendor.updated', vid, { from: { status: v.status, zone_id: v.zone_id, commission_bps: v.commission_bps }, to: b })
    if (v.status !== b.status) for (const u of (await q.query('select user_id from vendor_members where vendor_id=$1', [vid])).rows)
      fx.push({ kind: 'notify', userId: u.user_id, title: `${v.name}: ${b.status}`, body: b.status === 'approved' ? 'Add your menu and hours, then start taking orders.' : 'Contact support for details.', url: '/vendor' })
  })
  return c.json({ ok: true })
})
admin.post('/vendors/:id/members', async c => {
  const m = need(c, OPS), vid = id(c), b = await body(c, z.object({ email: z.email(), role: z.enum(['owner', 'staff']) }))
  const u = (await db().query('select id from users where email=$1', [b.email.toLowerCase()])).rows[0]
  if (!u) throw notFound('No account uses that email. Ask them to register first.')
  await db().query('insert into vendor_members values ($1,$2,$3) on conflict (vendor_id,user_id) do update set role=$3', [vid, u.id, b.role])
  await audit(db(), m.id, 'vendor.member_added', vid, { user: u.id, role: b.role })
  return c.json({ ok: true })
})

// ---- Riders ----
admin.get('/riders', async c => { need(c); return c.json((await db().query(`select r.*, u.full_name, u.phone, u.email, z.name as zone, exists(select 1 from assignments a where a.rider_id=r.user_id and a.status in ('accepted','picked_up')) as busy from riders r join users u on u.id=r.user_id left join zones z on z.id=r.zone_id order by (r.status='pending') desc, r.online desc, u.full_name`)).rows) })
admin.put('/riders/:id', async c => {
  const m = need(c, OPS), rid = id(c)
  const b = await body(c, z.object({ status: z.enum(['pending', 'approved', 'suspended', 'rejected']), zone_id: uuid.nullable() }))
  if (b.status === 'approved' && !b.zone_id) throw bad('Choose a delivery zone before approving.')
  await run(async (q, fx) => {
    const r = await q.query(`update riders set status=$2, zone_id=$3, online = online and $2='approved' where user_id=$1 returning user_id`, [rid, b.status, b.zone_id])
    if (!r.rows[0]) throw notFound()
    await audit(q, m.id, 'rider.updated', rid, b)
    fx.push({ kind: 'notify', userId: rid, title: `Rider profile: ${b.status}`, body: b.status === 'approved' ? 'You can go online now.' : 'Contact support for details.', url: '/rider' })
  })
  return c.json({ ok: true })
})

// ---- Zones and settings ----
const Zone = z.object({ name: str(60, 2), center_lat: lat, center_lng: lng, radius_m: z.number().int().min(200).max(50000), base_fee: money, per_km_fee: money, max_active_orders: z.number().int().min(1).max(5000), active: z.boolean() })
admin.get('/zones', async c => { need(c); return c.json((await db().query('select * from zones order by name')).rows) })
admin.post('/zones', async c => {
  const m = need(c, OPS), b = await body(c, Zone)
  const r = (await db().query('insert into zones(name,center_lat,center_lng,radius_m,base_fee,per_km_fee,max_active_orders,active) values ($1,$2,$3,$4,$5,$6,$7,$8) returning id', Object.values(order(b)))).rows[0]
  await audit(db(), m.id, 'zone.created', r.id, b)
  return c.json(r)
})
admin.put('/zones/:id', async c => {
  const m = need(c, OPS), zid = id(c), b = await body(c, Zone)
  await db().query('update zones set name=$2,center_lat=$3,center_lng=$4,radius_m=$5,base_fee=$6,per_km_fee=$7,max_active_orders=$8,active=$9 where id=$1', [zid, ...Object.values(order(b))])
  await audit(db(), m.id, 'zone.updated', zid, b)
  return c.json({ ok: true })
})
const order = (b: z.infer<typeof Zone>) => ({ a: b.name, b: b.center_lat, c: b.center_lng, d: b.radius_m, e: b.base_fee, f: b.per_km_fee, g: b.max_active_orders, h: b.active })
const SettingsPatch = z.object({
  commission_bps: z.number().int().min(0).max(5000), rider_share_bps: z.number().int().min(0).max(10000), service_fee: money, checkout_paused: z.boolean(),
  offer_seconds: z.number().int().min(15).max(600), offer_rounds: z.number().int().min(1).max(20), vendor_accept_minutes: z.number().int().min(2).max(120),
  payment_expiry_minutes: z.number().int().min(10).max(240), dual_approval: z.boolean(), location_retention_days: z.number().int().min(1).max(365), tax_note: str(200),
}).partial().strict()
admin.get('/settings', async c => { need(c); return c.json(await getSettings(db())) })
admin.put('/settings', async c => {
  const b = await body(c, SettingsPatch)
  // Pausing checkout is an operations action (rollback plan, SDLC 08); everything else changes money or policy.
  const m = Object.keys(b).every(k => k === 'checkout_paused') ? need(c, OPS) : need(c, 'admin_super')
  await run(async q => {
    const before = await getSettings(q)
    for (const [k, v] of Object.entries(b)) await q.query('insert into settings(key,value) values ($1,$2) on conflict (key) do update set value=$2, updated_at=now()', [k, JSON.stringify(v)])
    await audit(q, m.id, 'settings.updated', 'settings', { from: Object.fromEntries(Object.keys(b).map(k => [k, (before as any)[k]])), to: b })
  })
  return c.json({ ok: true })
})

// ---- Money ----
admin.get('/refunds', async c => { need(c); return c.json((await db().query(`select r.*, o.code, u.full_name as requested_by_name, p.reference from refunds r join orders o on o.id=r.order_id join payments p on p.id=r.payment_id left join users u on u.id=r.requested_by order by (r.status in ('requested','failed')) desc, r.created_at desc limit 100`)).rows) })
admin.post('/refunds/:id/:decision', async c => {
  const m = need(c, FIN), d = c.req.param('decision')
  if (d !== 'approve' && d !== 'reject') throw notFound()
  await decideRefund(m.id, id(c), d === 'approve')
  return c.json({ ok: true })
})
admin.get('/money', async c => {
  need(c, FIN)
  const accounts = (await db().query('select account, sum(amount)::int as balance from ledger_entries group by account order by account')).rows
  const payables = (await db().query(`select * from (
      select 'vendor' as party, v.id as party_id, v.name, (select -coalesce(sum(amount),0)::int from ledger_entries l where l.account='vendor_payable' and l.party_id=v.id) as owed from vendors v
      union all select 'rider', u.id, u.full_name, (select -coalesce(sum(amount),0)::int from ledger_entries l where l.account='rider_payable' and l.party_id=u.id) from riders r join users u on u.id=r.user_id) x
    left join lateral (select network, number, holder, updated_at from payout_accounts p where p.party=x.party and p.party_id=x.party_id) p on true where owed <> 0 order by owed desc`)).rows
  const settlements = (await db().query(`select s.*, coalesce(v.name,u.full_name) as name from settlements s left join vendors v on s.party='vendor' and v.id=s.party_id left join users u on s.party='rider' and u.id=s.party_id order by (s.status='requested') desc, s.created_at desc limit 60`)).rows
  const mismatches = (await db().query(`select p.reference,p.detail,p.verified_at,o.code from payments p join orders o on o.id=p.order_id where p.status='mismatch' order by p.verified_at desc limit 30`)).rows
  return c.json({ accounts, payables, settlements, mismatches })
})
admin.post('/settlements', async c => {
  const m = need(c, FIN), b = await body(c, z.object({ party: z.enum(['vendor', 'rider']), partyId: uuid }))
  await run(async q => {
    const amount = await owed(q, b.party, b.partyId)
    if (amount <= 0) throw conflict('Nothing is owed right now.')
    const s = (await q.query('insert into settlements(party,party_id,amount,created_by) values ($1,$2,$3,$4) returning id', [b.party, b.partyId, amount, m.id])).rows[0]
    await audit(q, m.id, 'settlement.requested', s.id, { ...b, amount })
  })
  return c.json({ ok: true })
})
/** Records a payout that finance has already made through the approved payout method. It does not move money itself. */
admin.post('/settlements/:id/:decision', async c => {
  const m = need(c, FIN), sid = id(c), d = c.req.param('decision')
  const b = await body(c, z.object({ reference: str(80) }))
  if (d !== 'paid' && d !== 'reject') throw notFound()
  if (d === 'paid' && b.reference.length < 3) throw bad('Enter the Mobile Money or bank reference.')
  await run(async q => {
    const s = (await q.query('select * from settlements where id=$1 for update', [sid])).rows[0]
    if (!s || s.status !== 'requested') throw conflict('This payout has already been decided.')
    if (d === 'paid' && (await getSettings(q)).dual_approval && s.created_by === m.id) throw forbidden('A different administrator must confirm this payout.')
    await q.query(`update settlements set status=$2, approved_by=$3, external_ref=$4, paid_at=case when $2='paid' then now() end where id=$1`, [sid, d === 'paid' ? 'paid' : 'rejected', m.id, b.reference])
    if (d === 'paid') await postSettlement(q, s)
    await audit(q, m.id, 'settlement.' + d, sid, { amount: s.amount, reference: b.reference })
  })
  return c.json({ ok: true })
})
admin.get('/reconcile', async c => {
  const m = need(c, FIN)
  const day = c.req.query('day') ?? new Date().toISOString().slice(0, 10)
  if (!/^\d{4}-\d\d-\d\d$/.test(day)) throw bad('Choose a date.')
  const r = await reconcile(new Date(day + 'T00:00:00Z'), new Date(day + 'T23:59:59.999Z'))
  await audit(db(), m.id, 'reconcile.run', day, { issues: r.issues.length })
  return c.json(r)
})

// ---- Support, people, audit ----
admin.get('/support', async c => { need(c); return c.json((await db().query(`select s.*, u.full_name, u.phone, o.code from support_cases s join users u on u.id=s.user_id left join orders o on o.id=s.order_id order by (s.status='open') desc, s.updated_at desc limit 100`)).rows) })
admin.post('/support/:id', async c => {
  const m = need(c, OPS), cid = id(c), b = await body(c, z.object({ message: str(2000), status: z.enum(['open', 'pending', 'closed']) }))
  await run(async (q, fx) => {
    const s = (await q.query('update support_cases set status=$2, updated_at=now() where id=$1 returning user_id, subject, order_id', [cid, b.status])).rows[0]
    if (!s) throw notFound()
    if (b.message) {
      await q.query('insert into support_messages(case_id,author_id,from_staff,body) values ($1,$2,true,$3)', [cid, m.id, b.message])
      fx.push({ kind: 'notify', userId: s.user_id, title: 'Support replied', body: s.subject, url: '/support/' + cid, orderId: s.order_id ?? undefined })
    }
    fx.push({ kind: 'event', userIds: [s.user_id], topic: 'support', id: cid })
  })
  return c.json({ ok: true })
})
admin.get('/people', async c => {
  need(c, OPS)
  const s = (c.req.query('q') ?? '').trim().toLowerCase()
  if (s.length < 3) {
    return c.json((await db().query(`select u.id,u.full_name,u.email,u.phone,u.status,array_agg(r.role) as roles from users u join user_roles r on r.user_id=u.id group by u.id order by u.full_name`)).rows)
  }
  return c.json((await db().query(`select u.id,u.full_name,u.email,u.phone,u.status,(select coalesce(array_agg(role),'{}') from user_roles r where r.user_id=u.id) as roles from users u where u.email like '%'||$1||'%' or u.phone like '%'||$1||'%' or lower(u.full_name) like '%'||$1||'%' limit 30`, [s])).rows)
})
admin.post('/people/:id/status', async c => {
  const m = need(c, OPS), uid = id(c), b = await body(c, z.object({ status: z.enum(['active', 'suspended']), reason: str(200, 5) }))
  if (uid === m.id) throw bad('You cannot suspend yourself.')
  await run(async q => {
    const isAdmin = (await q.query('select 1 from user_roles where user_id=$1', [uid])).rows[0]
    if (isAdmin && !m.roles.includes('admin_super')) throw forbidden()
    const r = await q.query(`update users set status=$2 where id=$1 and status<>'deleted' returning id`, [uid, b.status])
    if (!r.rows[0]) throw notFound()
    if (b.status === 'suspended') { await q.query('delete from sessions where user_id=$1', [uid]); await q.query('update riders set online=false where user_id=$1', [uid]) }
    await audit(q, m.id, 'user.' + b.status, uid, { reason: b.reason })
  })
  return c.json({ ok: true })
})
admin.post('/people/:id/roles', async c => {
  const m = need(c, 'admin_super'), uid = id(c), b = await body(c, z.object({ role: z.enum(['admin_super', 'admin_ops', 'admin_finance']), grant: z.boolean() }))
  await run(async q => {
    if (b.grant) {
      const u = (await q.query('select email_verified_at from users where id=$1', [uid])).rows[0]
      if (!u?.email_verified_at) throw bad('They must verify their email first.')
      await q.query('insert into user_roles(user_id,role,granted_by) values ($1,$2,$3) on conflict do nothing', [uid, b.role, m.id])
    } else {
      if (uid === m.id && b.role === 'admin_super') throw bad('Ask another super administrator to remove your own access.')
      await q.query('delete from user_roles where user_id=$1 and role=$2', [uid, b.role])
    }
    await q.query('delete from sessions where user_id=$1 and user_id<>$2', [uid, m.id])
    await audit(q, m.id, b.grant ? 'role.granted' : 'role.revoked', uid, { role: b.role })
  })
  return c.json({ ok: true })
})
admin.get('/audit', async c => {
  const m = need(c)
  return c.json(await db().asUser(viewer(m), async q => (await q.query('select id::int as id, actor_id, action, target, detail, created_at from audit_logs order by id desc limit 200')).rows).then(async rows => {
    const names = new Map((await db().query('select id, full_name from users where id = any($1::uuid[])', [[...new Set(rows.map(r => r.actor_id).filter(Boolean))]])).rows.map(u => [u.id, u.full_name]))
    return rows.map(r => ({ ...r, actor: names.get(r.actor_id) ?? 'System' }))
  }))
})
