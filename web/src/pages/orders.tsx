import { lazy, Suspense, useEffect, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { ghs, STALE_LOCATION_SECONDS, STATUS_LABEL, type OrderStatus } from '../../../shared/domain.ts'
import { post, useLive } from '../lib/api.ts'
import { Icon } from '../components/art.tsx'
import { Ask, clock, Empty, Form, Load, Note, Sheet, Status, useAction, useNow, when } from '../components/ui.tsx'
const Map = lazy(() => import('../components/map.tsx'))

export function Orders() {
  const live = useLive<any[]>('/orders', ['order'])
  return <div className="wrap narrow stack" style={{ paddingTop: 20 }}><h1>Orders</h1><Load live={live}>{list => list.length ? <>{list.map(o => <Link key={o.id} to={'/orders/' + o.id} className="card stack tight" style={{ textDecoration: 'none' }}>
    <div className="row between"><h3>{o.vendor ?? 'Restaurant'}</h3><Status s={o.status} /></div><p className="small muted clamp">{o.summary}</p><div className="row between small num"><span>{o.code}, {when(o.created_at)}</span><b>{ghs(o.total)}</b></div>
    {o.status === 'delivered' && !o.reviewed && <span className="small" style={{ fontWeight: 700 }}>Rate this order</span>}</Link>)}</> : <div className="card"><Empty title="No orders yet" text="Your orders and receipts will live here."><Link className="btn gold" to="/">Find food</Link></Empty></div>}</Load></div>
}
export function PayReturn() {
  const [p] = useSearchParams(), nav = useNavigate(), id = p.get('order') ?? ''
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    let stop = false
    ;(async () => {
      for (let i = 0; i < 8 && !stop; i++) {
        const s = await post(`/orders/${id}/check-payment`).then(r => r.status, () => 'error')
        if (s !== 'pending' && s !== 'error') break
        if (i === 2) setSlow(true)
        await new Promise(r => setTimeout(r, 2500))
      }
      if (!stop) nav('/orders/' + id, { replace: true })
    })()
    return () => { stop = true }
  }, [id])
  return <div className="wrap narrow" style={{ paddingTop: 30 }}><div className="card"><Empty title="Checking your payment" text={slow ? 'Mobile Money can take a minute. If you approved it, you do not need to pay again.' : 'One moment while we confirm it with Paystack.'} /></div></div>
}
const STEPS: [OrderStatus, string, string][] = [['paid', 'Paid', 'paid_at'], ['accepted', 'Restaurant accepted', 'accepted_at'], ['preparing', 'Cooking', ''], ['ready', 'Packed and ready', 'ready_at'], ['picked_up', 'On the way', 'picked_up_at'], ['delivered', 'Delivered', 'delivered_at']]

export function OrderPage() {
  const { id } = useParams()
  const live = useLive('/orders/' + id, ['order', 'location'], 20)
  return <div className="wrap" style={{ paddingTop: 20 }}><Load live={live}>{o => <View o={o} reload={live.reload} />}</Load></div>
}
function View({ o, reload }: { o: any; reload(): void }) {
  const { busy, error, go } = useAction()
  const [ask, setAsk] = useState<'cancel' | 'help' | null>(null)
  const now = useNow(15000)
  const i = STEPS.findIndex(s => s[0] === o.status), bad = ['rejected', 'cancelled', 'refunded', 'payment_failed'].includes(o.status)
  const unpaid = o.status === 'pending_payment' || o.status === 'payment_failed'
  const reason = [...o.events].reverse().find((e: any) => ['rejected', 'cancelled'].includes(e.to_status))?.note
  const age = o.location ? Math.max(0, Math.round((now - +new Date(o.location.recorded_at)) / 1000)) : 0
  const at = (s: string) => o.events.find((e: any) => e.to_status === s)?.created_at
  const pins = [{ lat: o.vendor_lat, lng: o.vendor_lng, icon: 'shop', tone: 'white' as const, label: o.vendor }, ...(o.delivery ? [{ lat: o.delivery.lat, lng: o.delivery.lng, icon: 'home', label: 'You' }] : []), ...(o.location ? [{ lat: o.location.lat, lng: o.location.lng, icon: 'bike', tone: 'black' as const, label: 'Rider' }] : [])]
  return <>
    <div className="row between" style={{ marginBottom: 16 }}><div><h1>{STATUS_LABEL[o.status as OrderStatus]}</h1><p>Order {o.code} from {o.vendor}</p></div>{o.promised_at && i >= 0 && o.status !== 'delivered' && <span className="pill num"><Icon n="clock" size={15} />By about {clock(o.promised_at)}</span>}</div>
    <div className="two"><div className="stack">
      {unpaid && <section className="card stack"><h2>{o.status === 'payment_failed' ? 'That payment did not go through' : 'Finish paying'}</h2><p>{o.status === 'payment_failed' ? 'Nothing was taken. You can try again.' : 'We hold your order while you pay. If you have just approved it, check again.'}</p>{error && <Note alert>{error.message}</Note>}
        <div className="row"><button className="btn black" disabled={busy} onClick={() => go(async () => location.assign((await post(`/orders/${o.id}/pay`)).url))}><Icon n="lock" size={18} />Pay {ghs(o.total)}</button><button className="btn" disabled={busy} onClick={() => go(async () => { await post(`/orders/${o.id}/check-payment`); reload() })}>I have paid, check again</button></div></section>}
      {bad && !unpaid && <section className="card stack"><h2>{STATUS_LABEL[o.status as OrderStatus]}</h2>{reason && <p>{reason}</p>}{o.refunds.length > 0 && <p>Your refund of {ghs(o.refunds[0].amount)} is {o.refunds[0].status === 'completed' ? 'complete' : 'on its way'}.</p>}</section>}
      {i >= 0 && <section className="card stack"><ol className="track">{STEPS.map(([s, label, f], k) => <li key={s} className={(k <= i ? 'done' : '') + (k === i ? ' now' : '')}><i>{k <= i && <Icon n="check" size={14} />}</i><b>{label}</b><span className="small num">{clock((f && o[f]) || at(s) || null)}</span></li>)}</ol>
        {['accepted', 'preparing', 'ready'].includes(o.status) && !o.rider && <Note>{o.dispatch_state === 'manual' ? 'Our team is finding you a rider.' : 'We are finding a rider while your food is prepared.'}</Note>}</section>}
      {o.pin && !unpaid && <section className="card row between" style={{ background: 'var(--ink)', color: '#fff' }}><div><h3>Delivery PIN</h3><p className="small">Give it to the rider only when you have your food.</p></div><span className="bigpin num" style={{ color: 'var(--gold)' }}>{o.pin}</span></section>}
      {o.rider && <section className="card row between"><div className="row"><Icon n="bike" size={30} /><div><h3>{o.rider.name} is your rider</h3><p className="small muted">{o.rider.vehicle}{o.rider.plate && `, ${o.rider.plate}`}</p></div></div><a className="btn" href={'tel:' + o.rider.phone}><Icon n="phone" size={19} />Call</a></section>}
      {o.status === 'picked_up' && <section className="card stack"><Suspense fallback={<div className="map tall" />}><Map center={pins[0]} pins={pins} tall /></Suspense>
        {!o.location ? <p className="small muted">Waiting for the rider's first location update.</p> : age > STALE_LOCATION_SECONDS ? <Note alert>Location is {age > 120 ? `${Math.round(age / 60)} minutes` : `${age} seconds`} old. The rider's phone may be locked or out of signal; call if you need to.</Note> : <p className="small muted num">Rider location updated {age < 20 ? 'just now' : `${age} seconds ago`}.</p>}</section>}
      {o.status === 'delivered' && <Rate o={o} reload={reload} />}
    </div>
    <aside className="stack"><section className="card stack"><h2>Receipt</h2><div className="stack tight num">{o.items.map((x: any) => <div key={x.id} className="money"><span>{x.qty} x {x.name}{x.note && <small className="muted"> ({x.note})</small>}</span><span>{ghs(x.unit_price * x.qty)}</span></div>)}<div className="money"><span>Delivery</span><span>{ghs(o.delivery_fee)}</span></div>{o.service_fee > 0 && <div className="money"><span>Service fee</span><span>{ghs(o.service_fee)}</span></div>}<div className="money total"><span>Total</span><span>{ghs(o.total)}</span></div></div>
      {o.payments.filter((p: any) => p.status === 'success').map((p: any) => <p key={p.reference} className="small muted" style={{ overflowWrap: 'anywhere' }}>Paid {when(p.verified_at)} by {p.channel.replace('_', ' ')}. Reference {p.reference}</p>)}
      {o.payments.some((p: any) => p.status === 'mismatch') && <Note alert>A payment needs checking by our team. Please do not pay again.</Note>}
      {o.refunds.map((r: any) => <p key={r.id} className="small">Refund {ghs(r.amount)}: {r.status === 'completed' ? 'completed ' + when(r.completed_at) : r.status === 'rejected' ? 'declined' : 'in progress'}</p>)}</section>
      {o.delivery && <section className="card stack tight"><h3>Delivering to</h3><p>{o.delivery.recipient}</p><p className="muted">{[o.delivery.line, o.delivery.landmark, o.delivery.digital_address].filter(Boolean).join(', ')}</p></section>}
      <section className="card row">{['pending_payment', 'payment_failed', 'paid'].includes(o.status) && <button className="btn" onClick={() => setAsk('cancel')}>Cancel order</button>}<button className="btn" onClick={() => setAsk('help')}><Icon n="chat" size={19} />Get help</button><a className="btn" href={'tel:' + o.vendor_phone}><Icon n="phone" size={19} />Restaurant</a></section>
    </aside></div>
    {ask === 'cancel' && <Ask title="Cancel this order?" label="Reason" min={0} action="Cancel order" onClose={() => setAsk(null)} onDone={async t => { await post(`/orders/${o.id}/cancel`, { reason: t }); reload() }}><p>{o.paid_at ? `You will get ${ghs(o.total)} back.` : 'Nothing has been taken.'}</p></Ask>}
    {ask === 'help' && <HelpSheet orderId={o.id} canRefund={o.status === 'delivered'} onClose={() => setAsk(null)} />}
  </>
}
function Rate({ o, reload }: { o: any; reload(): void }) {
  const [n, setN] = useState(0), [done, setDone] = useState(false)
  if (done) return <section className="card"><h3>Thank you. The kitchen will see your rating.</h3></section>
  return <section className="card stack"><h2>How was the food?</h2><span className="stars" role="radiogroup" aria-label="Rating">{[1, 2, 3, 4, 5].map(k => <button key={k} role="radio" aria-checked={n === k} aria-label={`${k} of 5`} onClick={() => setN(k)}><Icon n="star" size={32} fill={k <= n} /></button>)}</span>
    {n > 0 && <Form label="Send rating" onSubmit={async d => { await post(`/orders/${o.id}/review`, { rating: n, comment: d.comment }); setDone(true); reload() }}><label className="field">Say more (optional)<textarea name="comment" maxLength={400} /></label></Form>}</section>
}
export function HelpSheet({ orderId, canRefund, onClose }: { orderId: string | null; canRefund?: boolean; onClose(): void }) {
  const nav = useNavigate()
  return <Sheet title="How can we help?" onClose={onClose}><Form label="Send to support" onSubmit={async d => { const r = await post('/support', { orderId, subject: d.subject, message: d.message, wantsRefund: d.refund === 'on' }); nav('/support/' + r.id) }}>
    <label className="field">What is it about?<select name="subject" required>{(orderId ? ['Missing or wrong item', 'Food quality', 'Late delivery', 'Payment or refund', 'Rider', 'Something else'] : ['My account', 'Payment or refund', 'Partner question', 'Something else']).map(s => <option key={s}>{s}</option>)}</select></label>
    <label className="field">Tell us what happened<textarea name="message" required minLength={3} maxLength={2000} /></label>{canRefund && <label className="check"><input type="checkbox" name="refund" />I would like a refund</label>}</Form></Sheet>
}
