// Starting a payment, confirming it with the provider, webhooks and reconciliation.
import { adminIds, audit, db, memberIds, pay, run } from '../context.ts'
import { cfg } from '../config.ts'
import { AppError, conflict, humanCode, notFound, sha256 } from '../util.ts'
import { ghs } from '../../shared/domain.ts'
import { postCapture } from './ledger.ts'
import { lockOrder, SYSTEM, transition } from './orders.ts'
import { processRefunds, requestRefund, settleRefund } from './refunds.ts'

export async function startPayment(customer: { id: string; email: string }, orderId: string) {
  const p = await run(async (q, fx) => {
    const o = await lockOrder(q, orderId)
    if (o.customer_id !== customer.id) throw notFound('Order not found.')
    if (o.status === 'payment_failed') await transition(q, fx, o, 'pending_payment', { id: customer.id, role: 'customer' })
    if (o.status !== 'pending_payment') throw conflict('This order is not waiting for payment.')
    const open = (await q.query(`select * from payments where order_id=$1 and status='initiated' and authorization_url is not null order by created_at desc limit 1`, [o.id])).rows[0]
    if (open) return open
    const reference = `ADH-${o.code}-${humanCode(8)}`
    const row = (await q.query('insert into payments(order_id,reference,provider,amount) values ($1,$2,$3,$4) returning *', [o.id, reference, pay().name, o.total])).rows[0]
    return { ...row, code: o.code }
  })
  if (p.authorization_url) return { url: p.authorization_url as string, reference: p.reference as string }
  // Network call happens outside the transaction.
  const { url } = await pay().initialize({ reference: p.reference, email: customer.email, amount: p.amount, orderCode: p.code, callbackUrl: `${cfg.appUrl}/pay/return?order=${orderId}&reference=${p.reference}` })
  await db().query('update payments set authorization_url=$2 where id=$1', [p.id, url])
  return { url, reference: p.reference as string }
}

/** Asks the provider for the truth and applies it exactly once, however many times and in whatever order it is called. */
export async function confirmPayment(reference: string): Promise<'success' | 'failed' | 'pending' | 'mismatch' | 'unknown'> {
  const known = (await db().query('select * from payments where reference=$1', [reference])).rows[0]
  if (!known) return 'unknown'
  if (known.status === 'success' || known.status === 'mismatch') return known.status
  const v = await pay().verify(reference)
  if (v.status === 'pending') return 'pending'
  const result = await run(async (q, fx) => {
    const o = await lockOrder(q, known.order_id)
    const p = (await q.query('select * from payments where reference=$1 for update', [reference])).rows[0]
    if (p.status === 'success' || p.status === 'mismatch') return p.status
    if (v.status === 'failed') {
      if (p.status === 'failed') return 'failed'
      await q.query(`update payments set status='failed', verified_at=now() where id=$1`, [p.id])
      if (o.status === 'pending_payment') await transition(q, fx, o, 'payment_failed', SYSTEM)
      return 'failed'
    }
    if (v.currency !== 'GHS' || v.amount !== p.amount) {
      await q.query(`update payments set status='mismatch', detail=$2, verified_at=now() where id=$1`, [p.id, `expected ${p.amount} GHS, provider says ${v.amount} ${v.currency}`])
      await audit(q, null, 'payment.mismatch', reference, { expected: p.amount, got: v.amount, currency: v.currency })
      for (const a of await adminIds(q, ['admin_super', 'admin_finance']))
        fx.push({ kind: 'notify', userId: a, title: 'Payment mismatch', body: `${reference} does not match its order. Review before doing anything.`, url: '/admin/money', orderId: o.id })
      return 'mismatch'
    }
    await q.query(`update payments set status='success', fee=$2, channel=$3, verified_at=now() where id=$1`, [p.id, v.fee, v.channel])
    p.status = 'success'
    await postCapture(q, o.id, reference, p.amount, v.fee)
    if (o.status === 'pending_payment' || o.status === 'payment_failed') {
      await q.query('update orders set payment_id=$2 where id=$1', [o.id, p.id])
      await transition(q, fx, o, 'paid', SYSTEM)
      for (const u of await memberIds(q, o.vendor_id))
        fx.push({ kind: 'notify', userId: u, title: `New order ${o.code}`, body: `${ghs(o.subtotal)}. Accept or reject it now.`, url: '/vendor', orderId: o.id })
    } else {
      // Paid twice, or paid after the order was cancelled: keep the record, return the money.
      if (!o.payment_id) await q.query('update orders set payment_id=$2 where id=$1', [o.id, p.id])
      await requestRefund(q, fx, o, { amount: p.amount, reason: o.paid_at ? 'Duplicate payment' : 'Paid after the order closed', automatic: true, paymentId: p.id })
    }
    return 'success'
  })
  await processRefunds()
  return result as any
}

export async function handleWebhook(raw: string, signature: string) {
  if (!pay().signatureValid(raw, signature)) throw new AppError(401, 'Bad signature', 'signature')
  const ev = JSON.parse(raw)
  const reference: string | undefined = ev.data?.reference ?? ev.data?.transaction_reference
  const key = sha256(raw)
  const fresh = await db().query('insert into payment_events(event_key,type,reference) values ($1,$2,$3) on conflict do nothing returning event_key', [key, ev.event, reference ?? null])
  if (!fresh.rows.length) {
    const prev = (await db().query('select processed_at from payment_events where event_key=$1', [key])).rows[0]
    if (prev?.processed_at) return 'duplicate'
  }
  try {
    if (ev.event?.startsWith('charge.') && reference) await confirmPayment(reference)
    if (ev.event === 'refund.processed' || ev.event === 'refund.failed') {
      const outcome = ev.event === 'refund.processed' ? 'completed' : 'failed'
      const r = (await db().query(`select r.id from refunds r join payments p on p.id=r.payment_id where r.status='processing'
        and (r.provider_ref = $1 or (p.reference=$2 and r.amount=$3)) order by (r.provider_ref = $1) desc nulls last limit 1`,
        [String(ev.data?.id ?? ''), ev.data?.transaction_reference ?? '', Number(ev.data?.amount ?? 0)])).rows[0]
      if (r) await settleRefund(r.id, outcome)
    }
    await db().query('update payment_events set processed_at=now(), error=null where event_key=$1', [key])
    return 'processed'
  } catch (err: any) {
    await db().query('update payment_events set error=$2 where event_key=$1', [key, err.message])
    throw err // non-2xx makes the provider retry
  }
}

/** Daily check: provider's successful transactions against our payments and ledger. */
export async function reconcile(from: Date, to: Date) {
  const theirs = await pay().list(from, to)
  const refs = theirs.map(t => t.reference)
  const ours = (await db().query(`select p.reference, p.amount, p.status, o.code,
      (select coalesce(sum(-l.amount),0)::int from ledger_entries l where l.txn_key='capture:'||p.reference and l.account='customer_funds') as ledger
    from payments p join orders o on o.id=p.order_id where p.reference = any($1::text[]) or (p.status='success' and p.verified_at between $2 and $3)`, [refs, from, to])).rows
  const map = new Map(ours.map(o => [o.reference, o]))
  const issues: { reference: string; problem: string }[] = []
  for (const t of theirs) {
    const o = map.get(t.reference)
    if (!o) issues.push({ reference: t.reference, problem: 'Provider has a payment we do not know about' })
    else if (o.status !== 'success') issues.push({ reference: t.reference, problem: `Provider says paid, we say ${o.status}` })
    else if (o.amount !== t.amount) issues.push({ reference: t.reference, problem: `Amount differs: ours ${ghs(o.amount)}, provider ${ghs(t.amount)}` })
    else if (o.ledger !== o.amount) issues.push({ reference: t.reference, problem: 'Ledger entry is missing or wrong' })
  }
  const seen = new Set(refs)
  // Verification can land just outside the window the provider uses, so ask about each one before flagging it.
  for (const o of ours) if (o.status === 'success' && !seen.has(o.reference)) {
    const v = await pay().verify(o.reference)
    if (v.status !== 'success' || v.amount !== o.amount) issues.push({ reference: o.reference, problem: 'We say paid, provider does not' })
  }
  return { checked: theirs.length, ours: ours.filter(o => o.status === 'success').length, issues }
}
