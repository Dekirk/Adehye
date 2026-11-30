import { createHmac } from 'node:crypto'
import { AppError, safeEqual } from '../util.ts'
import type { PaymentProvider } from './provider.ts'

export function paystack(secret: string): PaymentProvider {
  async function call(method: string, path: string, body?: object) {
    let r: Response
    try {
      r = await fetch('https://api.paystack.co' + path, {
        method, headers: { authorization: `Bearer ${secret}`, 'content-type': 'application/json' },
        body: body && JSON.stringify(body), signal: AbortSignal.timeout(15000),
      })
    } catch { throw new AppError(502, 'The payment provider could not be reached. Please try again.', 'provider') }
    const j: any = await r.json().catch(() => ({}))
    if (!r.ok || !j.status) {
      console.error('[paystack]', method, path.split('?')[0], r.status, j.message)
      throw new AppError(502, 'The payment provider rejected the request. Please try again.', 'provider')
    }
    return j
  }
  return {
    name: 'paystack',
    async initialize(i) {
      const j = await call('POST', '/transaction/initialize', {
        email: i.email, amount: i.amount, currency: 'GHS', reference: i.reference, callback_url: i.callbackUrl,
        channels: ['mobile_money', 'card'], metadata: { order: i.orderCode },
      })
      return { url: j.data.authorization_url }
    },
    async verify(reference) {
      const { data: d } = await call('GET', '/transaction/verify/' + encodeURIComponent(reference))
      const status = d.status === 'success' ? 'success' : ['failed', 'reversed'].includes(d.status) ? 'failed' : 'pending'
      return { status, amount: d.amount, currency: d.currency, fee: d.fees ?? 0, channel: d.channel ?? '' }
    },
    async refund(reference, amount, refundId) {
      const { data } = await call('POST', '/refund', { transaction: reference, amount, merchant_note: 'refund ' + refundId })
      return { providerRef: String(data.id) }
    },
    async refundStatus(ref) {
      const { data } = await call('GET', '/refund/' + encodeURIComponent(ref))
      return data.status === 'processed' ? 'completed' : data.status === 'failed' ? 'failed' : 'processing'
    },
    async list(from, to) {
      const out: { reference: string; amount: number }[] = []
      for (let page = 1; page <= 50; page++) {
        const j = await call('GET', `/transaction?status=success&perPage=100&page=${page}&from=${from.toISOString()}&to=${to.toISOString()}`)
        out.push(...j.data.map((d: any) => ({ reference: d.reference, amount: d.amount })))
        if (j.data.length < 100) break
      }
      return out
    },
    signatureValid: (raw, sig) => safeEqual(createHmac('sha512', secret).update(raw).digest('hex'), sig),
  }
}
