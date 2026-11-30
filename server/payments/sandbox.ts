// Local stand-in for Paystack, used only when no PAYSTACK_SECRET_KEY is set and never in production.
// It exercises the exact same signed-webhook + server-verification path; no money moves.
import { createHmac } from 'node:crypto'
import type { Db } from '../db.ts'
import { safeEqual, token } from '../util.ts'
import type { PaymentProvider } from './provider.ts'

const SECRET = 'sandbox-' + token(16)
export const sandboxSign = (raw: string) => createHmac('sha512', SECRET).update(raw).digest('hex')

export async function sandbox(db: Db, appUrl: string): Promise<PaymentProvider> {
  await db.exec(`create table if not exists sandbox_transactions (
    reference text primary key, amount int not null, currency text not null default 'GHS', status text not null default 'pending',
    callback_url text not null, order_code text not null, updated_at timestamptz not null default now());
    alter table sandbox_transactions enable row level security;`)
  return {
    name: 'sandbox',
    async initialize(i) {
      await db.query('insert into sandbox_transactions(reference,amount,callback_url,order_code) values ($1,$2,$3,$4)', [i.reference, i.amount, i.callbackUrl, i.orderCode])
      return { url: `${appUrl}/sandbox/checkout/${i.reference}` }
    },
    async verify(reference) {
      const t = (await db.query('select * from sandbox_transactions where reference=$1', [reference])).rows[0]
      if (!t) return { status: 'pending', amount: 0, currency: 'GHS', fee: 0, channel: '' }
      return { status: t.status, amount: t.amount, currency: t.currency, fee: Math.round(t.amount * 0.0195), channel: 'mobile_money' }
    },
    async refund(_reference, _amount, refundId) { return { providerRef: 'SBX-' + refundId } },
    async refundStatus() { return 'completed' },
    async list(from, to) {
      return (await db.query(`select reference, amount from sandbox_transactions where status='success' and updated_at between $1 and $2`, [from, to])).rows as any
    },
    signatureValid: (raw, sig) => safeEqual(sandboxSign(raw), sig),
  }
}
