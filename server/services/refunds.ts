import type { Q } from '../db.ts'
import { adminIds, audit, db, getSettings, pay, run, type Fx } from '../context.ts'
import { bad, conflict, forbidden, notFound } from '../util.ts'
import { postRefund } from './ledger.ts'
import { lockOrder, SYSTEM, transition } from './orders.ts'

interface Ask { amount: number; reason: string; automatic?: boolean; by?: string | null; chargeTo?: 'platform' | 'vendor'; paymentId?: string }

/**
 * Creates a refund. Automatic ones (rejection, cancellation, duplicate payment) are a full return of money we must not keep,
 * so they are approved at once; everything else waits for a finance administrator.
 */
export async function requestRefund(q: Q, fx: Fx, o: any, ask: Ask) {
  const paymentId = ask.paymentId ?? o.payment_id
  const p = (await q.query(`select * from payments where id=$1 and order_id=$2 and status='success' for update`, [paymentId, o.id])).rows[0]
  if (!p) throw conflict('There is no successful payment to refund.')
  const used = (await q.query(`select coalesce(sum(amount),0)::int as n from refunds where payment_id=$1 and status not in ('failed','rejected')`, [p.id])).rows[0].n
  if (ask.amount <= 0 || used + ask.amount > p.amount) throw conflict('That is more than the amount left to refund.', 'refund_limit')
  const r = (await q.query(`insert into refunds(order_id,payment_id,amount,reason,charge_to,status,automatic,requested_by) values ($1,$2,$3,$4,$5,$6,$7,$8) returning *`,
    [o.id, p.id, ask.amount, ask.reason, ask.chargeTo ?? 'platform', ask.automatic ? 'approved' : 'requested', !!ask.automatic, ask.by ?? null])).rows[0]
  await audit(q, ask.by ?? null, 'refund.requested', r.id, { order: o.code, amount: ask.amount, automatic: !!ask.automatic, reason: ask.reason })
  const admins = await adminIds(q, ['admin_super', 'admin_finance'])
  fx.push({ kind: 'event', userIds: admins, topic: 'refund', id: r.id })
  if (!ask.automatic) for (const a of admins)
    fx.push({ kind: 'notify', userId: a, title: 'Refund needs approval', body: `Order ${o.code}`, url: '/admin/refunds', orderId: o.id })
  return r
}

export async function staffRefund(userId: string, orderId: string, i: { amount: number; reason: string; chargeTo: 'platform' | 'vendor' }) {
  return run(async (q, fx) => {
    const o = await lockOrder(q, orderId)
    if (o.status !== 'delivered') throw bad('Only delivered orders are refunded by hand. Cancel an active order instead and the refund starts automatically.')
    return requestRefund(q, fx, o, { ...i, by: userId })
  })
}

/** Independent review: with dual approval on, the person who asked cannot be the one who approves. */
export async function decideRefund(userId: string, refundId: string, approve: boolean) {
  await run(async q => {
    const r = (await q.query('select * from refunds where id=$1 for update', [refundId])).rows[0]
    if (!r) throw notFound()
    if (r.status === 'failed' && approve) {
      await q.query(`update refunds set status='approved', provider_ref=null, detail=null where id=$1`, [refundId])
      return audit(q, userId, 'refund.retried', refundId)
    }
    if (r.status !== 'requested') throw conflict('This refund has already been decided.')
    if ((await getSettings(q)).dual_approval && r.requested_by === userId) throw forbidden('A different administrator must approve this refund.')
    await q.query('update refunds set status=$2, approved_by=$3 where id=$1', [refundId, approve ? 'approved' : 'rejected', userId])
    await audit(q, userId, approve ? 'refund.approved' : 'refund.rejected', refundId, { amount: r.amount })
  })
  if (approve) await processRefunds()
}

let busy = false
/** Sends approved refunds to the provider. Claims each row first so two workers never send the same refund. */
export async function processRefunds() {
  if (busy) return
  busy = true
  try {
    for (;;) {
      const r = await run(async q => {
        const x = (await q.query(`select r.*, p.reference from refunds r join payments p on p.id=r.payment_id where r.status='approved' order by r.created_at limit 1 for update of r`)).rows[0]
        if (x) await q.query(`update refunds set status='processing' where id=$1 and status='approved'`, [x.id])
        return x
      })
      if (!r) break
      try {
        const { providerRef } = await pay().refund(r.reference, r.amount, r.id)
        await db().query('update refunds set provider_ref=$2 where id=$1', [r.id, providerRef])
        if (pay().name === 'sandbox') await settleRefund(r.id, 'completed')
      } catch (err: any) {
        // A timeout may mean the provider did act, so this is never retried automatically: a person checks first.
        await settleRefund(r.id, 'failed', err.message)
      }
    }
  } finally { busy = false }
}

export async function settleRefund(refundId: string, outcome: 'completed' | 'failed', detail = '') {
  await run(async (q, fx) => {
    const head = (await q.query('select order_id from refunds where id=$1', [refundId])).rows[0]
    if (!head) return
    const o = await lockOrder(q, head.order_id)
    const r = (await q.query('select * from refunds where id=$1 for update', [refundId])).rows[0]
    if (r.status !== 'processing') return
    await q.query(`update refunds set status=$2, detail=$3, completed_at = case when $2='completed' then now() end where id=$1`, [r.id, outcome, detail])
    const admins = await adminIds(q, ['admin_super', 'admin_finance'])
    fx.push({ kind: 'event', userIds: [o.customer_id, ...admins], topic: 'order', id: o.id })
    if (outcome === 'failed') {
      for (const a of admins) fx.push({ kind: 'notify', userId: a, title: 'Refund failed', body: `Order ${o.code}: check it with the provider before retrying.`, url: '/admin/refunds', orderId: o.id })
      return
    }
    const earned = o.status === 'delivered' && r.payment_id === o.payment_id
    await postRefund(q, r, o.vendor_id, earned)
    if ((o.status === 'rejected' || o.status === 'cancelled') && r.payment_id === o.payment_id) await transition(q, fx, o, 'refunded', SYSTEM)
    else fx.push({ kind: 'notify', userId: o.customer_id, title: `Refund completed (${o.code})`, body: 'The money has been returned to your payment method.', url: '/orders/' + o.id, orderId: o.id })
  })
}

/** Webhook fallback: ask the provider about refunds still in progress. */
export async function pollRefunds() {
  const { rows } = await db().query(`select id, provider_ref from refunds where status='processing' and provider_ref is not null limit 20`)
  for (const r of rows) {
    const s = await pay().refundStatus(r.provider_ref).catch(() => 'processing' as const)
    if (s !== 'processing') await settleRefund(r.id, s)
  }
}
