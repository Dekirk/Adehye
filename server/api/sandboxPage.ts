// Stand-in for the Paystack hosted page. Not mounted in production or when a Paystack key is set.
import { Hono } from 'hono'
import { html } from 'hono/html'
import { db } from '../context.ts'
import { handleWebhook } from '../services/checkout.ts'
import { sandboxSign } from '../payments/sandbox.ts'
import { BRAND } from '../../shared/brand.ts'

export const sandboxRoutes = new Hono()
const find = async (ref: string) => (await db().query('select * from sandbox_transactions where reference=$1', [ref])).rows[0]

sandboxRoutes.get('/checkout/:ref', async c => {
  const t = await find(c.req.param('ref'))
  if (!t) return c.notFound()
  return c.html(html`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Test payment</title>
<style>*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:${BRAND.gold};color:${BRAND.black};font:16px/1.5 system-ui;padding:20px}
main{background:#fff;border-radius:20px;padding:28px;width:100%;max-width:380px}b{display:block;font-size:34px;margin:6px 0 18px}button{width:100%;padding:15px;margin-top:10px;border-radius:12px;border:2px solid ${BRAND.black};background:#fff;font:600 16px system-ui;cursor:pointer}
button:first-of-type{background:${BRAND.gold}}p{margin:0}.n{background:${BRAND.black};color:#fff;padding:10px 14px;border-radius:10px;margin-bottom:20px;font-size:14px}</style>
<main><p class="n">Test payment page. No money moves. Paystack's own page appears here once your key is set.</p><p>Order ${t.order_code}</p><b>GHS ${(t.amount / 100).toFixed(2)}</b>
<form method="post"><button name="r" value="success">Pay with test Mobile Money</button><button name="r" value="failed">Decline payment</button><button name="r" value="pending">Leave without paying</button></form></main></html>`)
})
sandboxRoutes.post('/checkout/:ref', async c => {
  const ref = c.req.param('ref'), t = await find(ref)
  if (!t) return c.notFound()
  const r = (await c.req.parseBody()).r
  if ((r === 'success' || r === 'failed') && t.status === 'pending') {
    await db().query('update sandbox_transactions set status=$2, updated_at=now() where reference=$1', [ref, r])
    const raw = JSON.stringify({ event: 'charge.' + r, data: { reference: ref } })
    await handleWebhook(raw, sandboxSign(raw))
  }
  return c.redirect(t.callback_url)
})
