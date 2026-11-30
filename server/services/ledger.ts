// Double-entry ledger. Positive = debit, negative = credit. The database refuses a transaction that does not sum to zero.
import type { Q } from '../db.ts'

export type Account = 'provider_clearing' | 'customer_funds' | 'vendor_payable' | 'rider_payable' | 'commission'
  | 'delivery_margin' | 'service_fee' | 'processing_fee' | 'refund_expense'
interface Line { account: Account; amount: number; party?: string | null }

/** Posting the same txnKey twice does nothing, which makes retries and duplicate webhooks safe. */
export async function post(q: Q, txnKey: string, kind: string, orderId: string | null, lines: Line[]) {
  const seen = await q.query('select 1 from ledger_entries where txn_key=$1 limit 1', [txnKey])
  if (seen.rows.length) return false
  for (const l of lines) if (l.amount !== 0)
    await q.query('insert into ledger_entries(txn_key,kind,account,party_id,order_id,amount) values ($1,$2,$3,$4,$5,$6)',
      [txnKey, kind, l.account, l.party ?? null, orderId, l.amount])
  return true
}
/** Customer paid: money sits as a liability to the customer until the order is delivered. */
export const postCapture = (q: Q, orderId: string, reference: string, amount: number, fee: number) =>
  post(q, 'capture:' + reference, 'capture', orderId, [
    { account: 'provider_clearing', amount: amount - fee }, { account: 'processing_fee', amount: fee }, { account: 'customer_funds', amount: -amount },
  ])
/** Delivered: split the customer's money into what each party has earned. */
export const postDelivery = (q: Q, o: any, riderId: string) =>
  post(q, 'delivery:' + o.id, 'delivery', o.id, [
    { account: 'customer_funds', amount: o.total },
    { account: 'vendor_payable', amount: -o.vendor_payable, party: o.vendor_id },
    { account: 'rider_payable', amount: -o.rider_payable, party: riderId },
    { account: 'commission', amount: -o.commission },
    { account: 'delivery_margin', amount: -(o.delivery_fee - o.rider_payable) },
    { account: 'service_fee', amount: -o.service_fee },
  ])
export const postRefund = (q: Q, r: any, vendorId: string, earned: boolean) =>
  post(q, 'refund:' + r.id, 'refund', r.order_id, [
    earned
      ? r.charge_to === 'vendor' ? { account: 'vendor_payable', amount: r.amount, party: vendorId } : { account: 'refund_expense', amount: r.amount }
      : { account: 'customer_funds', amount: r.amount },
    { account: 'provider_clearing', amount: -r.amount },
  ])
export const postSettlement = (q: Q, s: any) =>
  post(q, 'settlement:' + s.id, 'settlement', null, [
    { account: s.party === 'vendor' ? 'vendor_payable' : 'rider_payable', amount: s.amount, party: s.party_id },
    { account: 'provider_clearing', amount: -s.amount },
  ])
/** What the platform owes a vendor or rider right now, less payouts awaiting approval. */
export async function owed(q: Q, party: 'vendor' | 'rider', partyId: string): Promise<number> {
  const r = await q.query(`select (coalesce((select -sum(amount) from ledger_entries where account=$1 and party_id=$2),0)
    - coalesce((select sum(amount) from settlements where party=$3 and party_id=$2 and status='requested'),0))::int as n`,
    [party + '_payable', partyId, party])
  return r.rows[0].n
}
