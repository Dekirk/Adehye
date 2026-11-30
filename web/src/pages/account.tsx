import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { del, post, useLive } from '../lib/api.ts'
import { useApp } from '../lib/state.tsx'
import { clearPrivate, enablePush, pushEndpoint, pushState, useInstall, type PushState } from '../lib/pwa.ts'
import { Icon } from '../components/art.tsx'
import { AddressForm } from '../components/address.tsx'
import { Empty, Form, Load, Note, Sheet, Status, useAction, when } from '../components/ui.tsx'

export function Account() {
  const { user, refresh, config, toast } = useApp(), nav = useNavigate()
  const addrs = useLive<any[]>('/addresses', [], 0)
  const [edit, setEdit] = useState<any>(null), [closing, setClosing] = useState(false), [push, setPush] = useState<PushState>('unsupported')
  const inst = useInstall(), { busy, error, go } = useAction()
  useEffect(() => { void pushState().then(setPush) }, [])
  if (!user) return null
  return <div className="wrap narrow stack" style={{ paddingTop: 20 }}>
    <div><h1>{user.name}</h1><p>{user.phone}, {user.email}</p></div>
    {!user.verified && <Note alert>Your email is not verified. <Link to="/verify?next=/account">Verify it now</Link></Note>}
    <section className="card list">
      {user.roles.length > 0 && <Link to="/admin" className="todo"><span className="row"><Icon n="crown" />Administration</span></Link>}
      {user.vendorIds.length > 0 ? <Link to="/vendor" className="todo"><span className="row"><Icon n="shop" />Your restaurant</span></Link> : <Link to="/join/restaurant" className="todo"><span className="row"><Icon n="shop" />Add your restaurant</span></Link>}
      {user.rider === 'approved' ? <Link to="/rider" className="todo"><span className="row"><Icon n="bike" />Ride</span></Link> : <Link to="/join/rider" className="todo"><span className="row"><Icon n="bike" />Ride with us</span>{user.rider && <Status s={user.rider} />}</Link>}
      <Link to="/support" className="todo"><span className="row"><Icon n="chat" />Support</span></Link>
    </section>
    <section className="card stack"><div className="row between"><h2>Addresses</h2><button className="btn sm" onClick={() => setEdit({})}><Icon n="plus" size={18} />Add</button></div>
      <Load live={addrs} h={60}>{l => l.length ? <div className="list">{l.map(a => <div key={a.id} className="row between"><div className="grow"><b>{a.label}</b><p className="small muted">{[a.line, a.landmark].filter(Boolean).join(', ')}</p></div><button className="btn sm" onClick={() => setEdit(a)}>Edit</button><button className="btn sm" onClick={() => go(async () => { await del('/addresses/' + a.id); await addrs.reload() }, 'Address removed')}>Remove</button></div>)}</div> : <p className="muted">No saved addresses yet.</p>}</Load></section>
    <section className="card stack"><h2>Notifications</h2>
      {push === 'on' ? <p>Order updates are on for this device.</p> : push === 'denied' ? <p>Notifications are blocked in your browser settings. Updates still appear here in the app.</p> : push === 'off' ? <><p>Get order updates even when the app is closed. Delivery depends on your phone and browser.</p><button className="btn gold" disabled={busy} onClick={() => go(async () => setPush(await enablePush(config!.vapid)))}><Icon n="bell" size={19} />Turn on notifications</button></> : <p>{inst.ios && !inst.installed ? 'On iPhone, add the app to your home screen first. Updates always appear in the app.' : 'This browser does not support push. Updates always appear in the app.'}</p>}
      {inst.can && <button className="btn" onClick={inst.install}>Install the app</button>}</section>
    <section className="card stack"><h2>Your data</h2><div className="row"><a className="btn sm" href="/api/auth/export" download>Download my data</a><button className="btn sm" onClick={() => setClosing(true)}>Delete my account</button></div><div className="row small"><Link to="/legal/privacy">Privacy</Link><Link to="/legal/terms">Terms</Link><Link to="/legal/refunds">Refunds</Link></div></section>
    {error && <Note alert>{error.message}</Note>}
    <button className="btn" onClick={() => go(async () => { await post('/auth/logout', { endpoint: await pushEndpoint() }); clearPrivate(); await refresh(); nav('/') })}>Sign out</button>
    {edit && <Sheet title={edit.id ? 'Edit address' : 'New address'} onClose={() => setEdit(null)}><AddressForm value={edit.id ? edit : undefined} onSaved={() => { setEdit(null); void addrs.reload(); toast('Address saved') }} /></Sheet>}
    {closing && <Sheet title="Delete your account?" onClose={() => setClosing(false)}><p>Your details and addresses are erased. Past orders stay in our accounts without your name. This cannot be undone.</p><Form label="Delete my account" tone="black" onSubmit={async d => { await post('/auth/delete', { password: d.password }); await refresh(); nav('/') }}><label className="field">Your password<input name="password" type="password" required autoComplete="current-password" /></label></Form></Sheet>}
  </div>
}
export function Notifications({ items, reload }: { items: any[] | null; reload(): void }) {
  useEffect(() => { if (items?.some(n => !n.read_at)) { const t = setTimeout(() => void post('/notifications/read').then(reload), 1500); return () => clearTimeout(t) } }, [items])
  return <div className="wrap narrow stack" style={{ paddingTop: 20 }}><h1>Notifications</h1><section className="card">{items?.length ? <div className="list">{items.map(n => <Link key={n.id} to={n.url} style={{ textDecoration: 'none' }} className="row"><span style={{ width: 10, height: 10, borderRadius: 9, background: n.read_at ? 'transparent' : 'var(--gold)', border: n.read_at ? 0 : '2px solid var(--ink)' }} /><span className="grow"><b>{n.title}</b><br /><span className="small muted">{n.body}</span></span><span className="small muted num">{when(n.created_at)}</span></Link>)}</div> : <Empty title="Nothing yet" text="Order updates appear here." />}</section></div>
}
