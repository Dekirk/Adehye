// Background work: payment follow-up, expiry, dispatch rounds, refunds, retention.
import { db, getSettings, run } from './context.ts'
import { confirmPayment } from './services/checkout.ts'
import { advanceDispatch } from './services/dispatch.ts'
import { lockOrder, releaseStock, SYSTEM, transition } from './services/orders.ts'
import { pollRefunds, processRefunds, requestRefund } from './services/refunds.ts'

async function each(name: string, rows: any[], fn: (r: any) => Promise<unknown>) {
  for (const r of rows) try { await fn(r) } catch (err: any) { console.error(`[job ${name}]`, err.message) }
}
export async function tick() {
  const s = await getSettings(db())
  // Delayed or lost webhooks: ask the provider ourselves.
  await each('verify', (await db().query(`select reference from payments where status='initiated' and authorization_url is not null
    and created_at < now() - interval '45 seconds' and created_at > now() - interval '2 days' order by random() limit 10`)).rows, r => confirmPayment(r.reference))
  await each('expire', (await db().query(`select id from orders where status in ('pending_payment','payment_failed') and created_at < now() - $1 * interval '1 minute' limit 50`, [s.payment_expiry_minutes])).rows,
    r => run(async (q, fx) => {
      const o = await lockOrder(q, r.id)
      if (o.status !== 'pending_payment' && o.status !== 'payment_failed') return
      await transition(q, fx, o, 'cancelled', SYSTEM, 'Payment was not completed in time')
      await releaseStock(q, o)
    }))
  await each('vendor-timeout', (await db().query(`select id from orders where status='paid' and paid_at < now() - $1 * interval '1 minute' limit 50`, [s.vendor_accept_minutes])).rows,
    r => run(async (q, fx) => {
      const o = await lockOrder(q, r.id)
      if (o.status !== 'paid') return
      await transition(q, fx, o, 'rejected', SYSTEM, 'The restaurant did not respond in time')
      await releaseStock(q, o)
      await requestRefund(q, fx, o, { amount: o.total, reason: 'Restaurant did not respond', automatic: true })
    }))
  await each('dispatch', (await db().query(`select id from orders where dispatch_state='offering' and status in ('accepted','preparing','ready') and offer_expires_at < now() limit 50`)).rows, r => advanceDispatch(r.id))
  await processRefunds()
}
export async function slowTick() {
  await pollRefunds()
  const s = await getSettings(db())
  await db().query(`delete from rider_locations where recorded_at < now() - $1 * interval '1 day'`, [s.location_retention_days])
  await db().query(`delete from rate_limits where reset_at < now()`)
  await db().query(`delete from sessions where expires_at < now()`)
  await db().query(`delete from otps where expires_at < now() - interval '1 day'`)
  await db().query(`delete from notifications where created_at < now() - interval '90 days'`)
  // A rider whose phone has been silent for an hour and who has no delivery is taken offline.
  await db().query(`update riders r set online=false where online and last_seen_at < now() - interval '1 hour'
    and not exists (select 1 from assignments a where a.rider_id=r.user_id and a.status in ('accepted','picked_up'))`)
}
export function startJobs() {
  let on = true
  const loop = async (fn: () => Promise<void>, ms: number) => {
    while (on) {
      await fn().catch(e => console.error('[jobs]', e.message))
      await new Promise(r => setTimeout(r, ms).unref?.())
    }
  }
  void loop(tick, 5000)
  void loop(slowTick, 300000)
  return () => { on = false }
}
