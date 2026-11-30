import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { ghs } from '../../../shared/domain.ts'
import { ApiError, post, useLive } from '../lib/api.ts'
import { useApp } from '../lib/state.tsx'
import { Icon } from '../components/art.tsx'
import { AddressForm } from '../components/address.tsx'
import { Empty, Note, Stepper, useAction } from '../components/ui.tsx'

export function Basket() {
  const { user, cart, setCart, place, offline } = useApp()
  const nav = useNavigate()
  const addrs = useLive<any[]>(user ? '/addresses' : null, [], 0)
  const [addressId, setAddressId] = useState<string | null>(null), [adding, setAdding] = useState(false), [note, setNote] = useState('')
  const [quote, setQuote] = useState<any>(null), [qErr, setQErr] = useState<ApiError | null>(null)
  const { busy, error, go } = useAction()
  const key = useRef(crypto.randomUUID())
  const lines = cart?.lines ?? []
  const payload = cart && addressId ? { vendorId: cart.vendorId, addressId, lines: lines.map(l => ({ itemId: l.itemId, qty: l.qty, note: l.note })) } : null
  const sig = JSON.stringify(payload)

  useEffect(() => {
    if (!addrs.data?.length || addressId) return
    const near = place && addrs.data.find(a => a.lat === place.lat && a.lng === place.lng)
    setAddressId((near ?? addrs.data[0]).id)
  }, [addrs.data])
  async function price() {
    if (!payload) return setQuote(null)
    try { setQuote(await post('/quote', payload)); setQErr(null) } catch (e) { setQuote(null); setQErr(e as ApiError) }
  }
  useEffect(() => { key.current = crypto.randomUUID(); const t = setTimeout(price, 250); return () => clearTimeout(t) }, [sig])

  if (!cart || !lines.length) return <div className="wrap narrow" style={{ paddingTop: 20 }}><div className="card"><Empty title="Your basket is empty" text="Find something good and it will wait for you here."><Link to="/" className="btn gold">Find food</Link></Empty></div></div>
  const setQty = (i: number, qty: number) => { const n = qty ? lines.map((l, j) => j === i ? { ...l, qty } : l) : lines.filter((_, j) => j !== i); setCart(n.length ? { ...cart, lines: n } : null) }
  const subtotal = lines.reduce((n, l) => n + l.price * l.qty, 0)

  const placeOrder = () => go(async () => {
    try {
      const { id } = await post('/orders', { ...payload, note, idempotencyKey: key.current, expectedTotal: quote.total })
      setCart(null)
      // Once the order exists, a payment hiccup is recoverable from its page.
      try { const { url } = await post(`/orders/${id}/pay`); location.assign(url) } catch { nav('/orders/' + id) }
    } catch (e) { if ((e as ApiError).code === 'price_changed') await price(); throw e }
  })
  return <div className="wrap" style={{ paddingTop: 20 }}><h1 style={{ marginBottom: 16 }}>Your basket</h1><div className="two">
    <div className="stack">
      <section className="card"><div className="row between"><h2>{cart.vendor}</h2><Link to={'/r/' + cart.slug} className="btn sm">Add more</Link></div>
        <div className="list">{lines.map((l, i) => <div key={l.itemId + l.note} className="row between" style={{ flexWrap: 'nowrap' }}><div className="grow"><b>{l.name}</b>{l.note && <p className="small muted">{l.note}</p>}<p className="small num">{ghs(l.price * l.qty)}</p></div><Stepper n={l.qty} set={n => setQty(i, n)} /></div>)}</div>
        <label className="field">Note for this order<input value={note} maxLength={300} onChange={e => setNote(e.target.value)} placeholder="Cutlery, allergies" /></label>
      </section>
      {user && <section className="card stack"><h2>Deliver to</h2>
        {addrs.data?.map(a => <button key={a.id} className={'pickrow' + (a.id === addressId ? ' on' : '')} aria-pressed={a.id === addressId} onClick={() => setAddressId(a.id)}><Icon n="pin" /><span className="grow"><b>{a.label}</b><br /><span className="small muted">{[a.line, a.landmark, a.digital_address].filter(Boolean).join(', ')}</span></span>{a.id === addressId && <Icon n="check" />}</button>)}
        {adding || addrs.data?.length === 0 ? <AddressForm start={place} onSaved={a => { setAdding(false); void addrs.reload(); setAddressId(a.id) }} onCancel={addrs.data?.length ? () => setAdding(false) : undefined} /> : <button className="btn" onClick={() => setAdding(true)}><Icon n="plus" size={19} />New address</button>}
      </section>}
    </div>
    <section className="card stack side"><h2>Total</h2>
      <div className="stack tight num"><div className="money"><span>Food</span><span>{ghs(quote?.subtotal ?? subtotal)}</span></div>
        {quote && <><div className="money"><span>Delivery ({(quote.distance / 1000).toFixed(1)} km)</span><span>{ghs(quote.delivery_fee)}</span></div>{quote.service_fee > 0 && <div className="money"><span>Service fee</span><span>{ghs(quote.service_fee)}</span></div>}{quote.discount > 0 && <div className="money"><span>Discount</span><span>−{ghs(quote.discount)}</span></div>}<div className="money total"><span>To pay</span><span>{ghs(quote.total)}</span></div><p className="small muted">{quote.taxNote} About {quote.etaMinutes} minutes.</p></>}
      </div>
      {!user ? <><p>Sign in to choose an address and pay.</p><Link className="btn black full" to="/login?next=/basket">Sign in to continue</Link><Link className="btn full" to="/register?next=/basket">Create an account</Link></>
        : !user.verified ? <><Note>Verify your email before your first order.</Note><Link className="btn black full" to="/verify?next=/basket">Verify email</Link></>
          : <>{qErr && <Note alert>{qErr.message}</Note>}{error && <Note alert>{error.message}</Note>}
            <button className="btn black full" disabled={!quote || busy || offline} onClick={placeOrder}><Icon n="lock" size={18} />{busy ? 'Opening payment' : quote ? `Pay ${ghs(quote.total)}` : addressId ? 'Checking prices' : 'Choose an address'}</button>
            <p className="small muted">Mobile Money or card, on Paystack's secure page. We never see your card or MoMo PIN.</p></>}
    </section>
  </div></div>
}
