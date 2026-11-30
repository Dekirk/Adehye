import { useEffect, useRef, useState } from 'react'
import { NavLink, Route, Routes } from 'react-router'
import { ghs } from '../../../shared/domain.ts'
import { post, put, useLive } from '../lib/api.ts'
import { useApp } from '../lib/state.tsx'
import { Icon } from '../components/art.tsx'
import Map from '../components/map.tsx'
import { PayoutForm, Settled } from '../components/payout.tsx'
import { Ask, Empty, Form, Load, Note, Switch, useAction, useNow, when } from '../components/ui.tsx'

export default function Rider() {
  const live = useLive('/rider/state', ['offer', 'order', 'notification'], 10)
  return <div className="wrap narrow"><Load live={live}>{s => {
    if (!s.profile || s.profile.status !== 'approved') return <div className="card" style={{ marginTop: 20 }}><Empty title={s.profile ? 'Not approved yet' : 'No rider profile'} text="Open Account to apply or check your application." /></div>
    return <div className="shell"><div className="row between"><h1>Ride</h1>{s.profile.zone && <span className="pill">{s.profile.zone}</span>}</div>
      <nav className="side-nav" aria-label="Rider">{[['', 'Deliveries', 'bike'], ['money', 'Earnings', 'money']].map(([p, t, i]) => <NavLink key={p} end={!p} to={p ? '/rider/' + p : '/rider'} className={({ isActive }) => isActive ? 'on' : ''}><Icon n={i} size={19} />{t}</NavLink>)}</nav>
      <div><Routes><Route index element={<Work s={s} reload={live.reload} />} /><Route path="money" element={<Money payout={s.profile.payout} />} /></Routes></div></div>
  }}</Load></div>
}
/** Sends GPS while online. Browsers stop this when the screen locks, so we say so and ask to keep the screen on. */
function useGps(on: boolean) {
  const [state, setState] = useState<{ at: number; error: string }>({ at: 0, error: '' })
  const last = useRef(0)
  useEffect(() => {
    if (!on || !navigator.geolocation) return
    let wake: any
    const hold = () => { if (document.visibilityState === 'visible') (navigator as any).wakeLock?.request('screen').then((w: any) => { wake = w }, () => {}) }
    hold(); document.addEventListener('visibilitychange', hold)
    const id = navigator.geolocation.watchPosition(p => {
      if (Date.now() - last.current < 8000) return
      last.current = Date.now()
      post('/rider/location', { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: Math.min(99999, p.coords.accuracy) }).then(() => setState({ at: Date.now(), error: '' }), () => setState(s => ({ ...s, error: 'Location could not be sent. Check your connection.' })))
    }, e => setState(s => ({ ...s, error: e.code === 1 ? 'Location is blocked. Allow it in your browser so customers can follow the delivery.' : 'GPS signal is weak.' })), { enableHighAccuracy: true, maximumAge: 5000 })
    return () => { navigator.geolocation.clearWatch(id); document.removeEventListener('visibilitychange', hold); wake?.release?.() }
  }, [on])
  return state
}
function Work({ s, reload }: { s: any; reload(): void }) {
  const { busy, error, go } = useAction(), now = useNow()
  const gps = useGps(s.profile.online || !!s.job)
  const offers = s.offers.filter((o: any) => +new Date(o.expires_at) > now)
  useEffect(() => { if (offers.length) navigator.vibrate?.([200, 100, 200]) }, [offers.length])
  return <div className="stack">
    <div className="card row between"><Switch on={s.profile.online} disabled={busy} onChange={on => go(async () => { await put('/rider/online', { online: on }); reload() })}>{s.profile.online ? 'You are online' : 'You are offline'}</Switch>{(s.profile.online || s.job) && <span className="small muted num">{gps.at ? `Location sent ${Math.round((now - gps.at) / 1000)} s ago` : 'Waiting for GPS'}</span>}</div>
    {(gps.error || (s.job && gps.at > 0 && now - gps.at > 60000)) && <Note alert>{gps.error || 'Your location has not been sent for a minute. Keep this screen open.'}</Note>}
    {error && <Note alert>{error.message}</Note>}
    {s.job ? <Job o={s.job} reload={reload} /> : offers.length ? offers.map((o: any) => <article key={o.id} className="ticket new"><div className="row between"><h2>{o.vendor}</h2><b className="code num">{ghs(o.rider_payable)}</b></div><p className="muted">{o.vendor_address}</p><p className="num">{(o.distance_m / 1000).toFixed(1)} km from pickup to customer</p><div className="row"><button className="btn black grow" disabled={busy} onClick={() => go(async () => { try { await post(`/rider/offers/${o.id}/accept`) } finally { reload() } })}>Accept ({Math.max(0, Math.ceil((+new Date(o.expires_at) - now) / 1000))} s)</button><button className="btn" disabled={busy} onClick={() => go(async () => { await post(`/rider/offers/${o.id}/decline`); reload() })}>Decline</button></div></article>)
      : <div className="card"><Empty title={s.profile.online ? 'Waiting for deliveries' : 'Go online to start'} text={s.profile.online ? 'Keep this screen open. Offers appear here.' : undefined} /></div>}
  </div>
}
function Job({ o, reload }: { o: any; reload(): void }) {
  const { busy, error, go } = useAction()
  const [release, setRelease] = useState(false)
  const toShop = o.status !== 'picked_up'
  const target = toShop ? { lat: o.vendor_lat, lng: o.vendor_lng } : { lat: o.delivery.lat, lng: o.delivery.lng }
  return <section className="card stack"><div className="row between"><h2>{toShop ? 'Collect from ' + o.vendor : 'Deliver to ' + o.delivery.recipient}</h2><span className="pill gold">{o.code}</span></div>
    <Map center={target} pins={[{ lat: o.vendor_lat, lng: o.vendor_lng, icon: 'shop', tone: toShop ? '' : 'white', label: o.vendor }, { lat: o.delivery.lat, lng: o.delivery.lng, icon: 'home', tone: toShop ? 'white' : '', label: 'Customer' }]} />
    {toShop ? <p>{o.vendor_address}</p> : <div><p><b>{o.delivery.line}</b></p><p>{[o.delivery.landmark, o.delivery.digital_address].filter(Boolean).join(', ')}</p>{o.delivery.notes && <Note>{o.delivery.notes}</Note>}</div>}
    <div className="row"><a className="btn" target="_blank" rel="noreferrer" href={`https://www.google.com/maps/dir/?api=1&destination=${target.lat},${target.lng}`}><Icon n="nav" size={19} />Navigate</a><a className="btn" href={'tel:' + (toShop ? o.vendor_phone : o.delivery.phone)}><Icon n="phone" size={19} />Call</a></div>
    <div className="list">{o.items.map((i: any) => <div key={i.id}><b className="num">{i.qty} x</b> {i.name}</div>)}</div><div className="money num"><span>You earn</span><b>{ghs(o.rider_payable)}</b></div>
    {error && <Note alert>{error.message}</Note>}
    {toShop ? <><button className="btn black full" disabled={busy || o.status !== 'ready'} onClick={() => go(async () => { await post(`/rider/orders/${o.id}/pickup`); reload() }, 'Picked up')}>{o.status === 'ready' ? 'I have the food' : 'Waiting for the kitchen'}</button><button className="btn ghost" onClick={() => setRelease(true)}>I cannot do this delivery</button></>
      : <Form label="Confirm delivery" tone="black" onSubmit={async d => { try { await post(`/rider/orders/${o.id}/deliver`, { pin: d.pin }) } finally { reload() } }}><label className="field">Customer's 4-digit PIN<input name="pin" required inputMode="numeric" pattern="\d{4}" maxLength={4} autoComplete="off" style={{ fontSize: '1.6rem', letterSpacing: '.3em' }} /></label></Form>}
    {release && <Ask title="Give this delivery back?" label="What happened?" action="Give back" onClose={() => setRelease(false)} onDone={async t => { await post(`/rider/orders/${o.id}/release`, { reason: t }); reload() }} />}</section>
}
function Money({ payout }: { payout: any }) {
  const live = useLive('/rider/earnings')
  return <Load live={live}>{d => <div className="stack"><div className="kpis"><div className="kpi"><b className="num">{ghs(d.owed)}</b><span>Owed to you now</span></div><div className="kpi"><b className="num">{d.deliveries.length}</b><span>Recent deliveries</span></div></div>{d.deliveries.length > 0 && <section className="card list">{d.deliveries.map((x: any) => <div key={x.code} className="row between"><span><b>{x.code}</b> <span className="small muted">{when(x.delivered_at)}</span></span><b className="num">{ghs(x.rider_payable)}</b></div>)}</section>}<Settled list={d.settlements} /><PayoutForm value={payout} path="/rider/payout" /></div>}</Load>
}
