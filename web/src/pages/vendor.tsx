import { useEffect, useState } from 'react'
import { Link, NavLink, Route, Routes } from 'react-router'
import { ghs } from '../../../shared/domain.ts'
import { post, put, useLive, useTopic } from '../lib/api.ts'
import { useApp } from '../lib/state.tsx'
import { Icon } from '../components/art.tsx'
import { PayoutForm, Settled } from '../components/payout.tsx'
import { Ask, Empty, Form, Load, Note, Status, Switch, useAction, useNow, when } from '../components/ui.tsx'
import { Menu, uploadImage } from './vendorMenu.tsx'
import { CuisinePick } from './join.tsx'
import { DAYS, hhmm } from './restaurant.tsx'

export default function Vendor() {
  const mine = useLive<any[]>('/vendor/mine', ['notification'], 60)
  const [pick, setPick] = useState(0)
  return <div className="wrap"><Load live={mine}>{l => {
    if (!l.length) return <div className="card" style={{ marginTop: 20 }}><Empty title="No restaurant yet"><Link className="btn gold" to="/join/restaurant">Add your restaurant</Link></Empty></div>
    const v = l[Math.min(pick, l.length - 1)]
    return <div className="shell"><div className="row between"><h1>{v.name}</h1>{l.length > 1 && <select className="input" style={{ width: 'auto' }} value={pick} onChange={e => setPick(+e.target.value)} aria-label="Restaurant">{l.map((x, i) => <option key={x.id} value={i}>{x.name}</option>)}</select>}{v.status !== 'approved' && <Status s={v.status} />}</div>
      {v.status === 'pending' && <Note>Your application is being reviewed. You can prepare your menu and hours now; customers see you once you are approved.</Note>}{v.status === 'suspended' && <Note alert>Your restaurant is suspended. Contact support.</Note>}
      <nav className="side-nav" aria-label="Restaurant">{[['', 'Orders', 'list'], ['menu', 'Menu', 'bag'], ['history', 'History', 'clock'], ['money', 'Earnings', 'money'], ['settings', 'Settings', 'shop']].map(([p, t, i]) => <NavLink key={p} end={!p} to={p ? '/vendor/' + p : '/vendor'} className={({ isActive }) => isActive ? 'on' : ''}><Icon n={i} size={19} />{t}</NavLink>)}</nav>
      <div key={v.id}><Routes><Route index element={<Board v={v} reload={mine.reload} />} /><Route path="menu" element={<Menu vid={v.id} />} /><Route path="history" element={<History vid={v.id} />} /><Route path="money" element={<Money vid={v.id} />} /><Route path="settings" element={<Settings vid={v.id} />} /></Routes></div></div>
  }}</Load></div>
}
function chime() {
  try { const a = new AudioContext(); [0, .25, .5].forEach((t, i) => { const o = a.createOscillator(), g = a.createGain(); o.frequency.value = [660, 880, 990][i]; g.gain.setValueAtTime(.2, a.currentTime + t); g.gain.exponentialRampToValueAtTime(.001, a.currentTime + t + .22); o.connect(g).connect(a.destination); o.start(a.currentTime + t); o.stop(a.currentTime + t + .23) }) } catch { /* sound blocked until first tap */ }
}
function Board({ v, reload }: { v: any; reload(): void }) {
  const live = useLive<any[]>(`/vendor/${v.id}/orders`, ['order', 'notification'], 15)
  const { busy, error, go } = useAction(), now = useNow(10000)
  const [reject, setReject] = useState<any>(null)
  const fresh = live.data?.filter(o => o.status === 'paid').length ?? 0
  useEffect(() => { if (fresh > 0) { chime(); const t = setInterval(chime, 15000); return () => clearInterval(t) } }, [fresh])
  useTopic(t => { if (t === 'notification') void live.reload() })
  const act = (o: any, a: string, msg: string) => go(async () => { await post(`/vendor/${v.id}/orders/${o.id}/${a}`); await live.reload() }, msg)
  const next: Record<string, [string, string, string]> = { paid: ['accept', 'Accept', 'Order accepted'], accepted: ['preparing', 'Start cooking', 'Cooking'], preparing: ['ready', 'Mark ready', 'Marked ready'] }
  return <div className="stack">{v.status === 'approved' && <div className="card row between"><Switch on={v.accepting} disabled={busy} onChange={on => go(async () => { await put(`/vendor/${v.id}/accepting`, { accepting: on }); reload() })}>{v.accepting ? 'Taking orders' : 'Not taking orders'}</Switch><span className="small muted">Your opening hours still apply.</span></div>}
    {error && <Note alert>{error.message}</Note>}
    <Load live={live}>{l => l.length ? <div className="board">{l.map(o => <article key={o.id} className={'ticket' + (o.status === 'paid' ? ' new' : '')}><div className="row between"><span className="code">{o.code}</span><Status s={o.status}>{o.status === 'paid' ? 'New' : undefined}</Status></div>
      <p className="small muted num">Paid {Math.max(0, Math.round((now - +new Date(o.paid_at)) / 60000))} min ago{o.status !== 'paid' && (o.dispatch_state === 'assigned' ? ', rider assigned' : ', finding rider')}</p>
      <ul>{o.items.map((i: any, k: number) => <li key={k}><b className="num">{i.qty} x</b> {i.name}{i.note && <div className="small" style={{ background: 'var(--gold-pale)', padding: '2px 8px', borderRadius: 7 }}>{i.note}</div>}</li>)}</ul>{o.note && <Note>{o.note}</Note>}
      <div className="money num"><span>You earn</span><b>{ghs(o.vendor_payable)}</b></div>
      <div className="row">{next[o.status] && <button className="btn gold grow" disabled={busy} onClick={() => act(o, next[o.status][0], next[o.status][2])}>{next[o.status][1]}</button>}{o.status === 'paid' && <button className="btn" disabled={busy} onClick={() => setReject(o)}>Reject</button>}{o.status === 'ready' && <p className="small">Hand over to the rider and check the code {o.code}.</p>}</div></article>)}</div>
      : <div className="card"><Empty title="No orders right now" text="Keep this screen open. New orders appear here with a sound." /></div>}</Load>
    {reject && <Ask title={`Reject ${reject.code}?`} label="Reason the customer will see" action="Reject and refund" onClose={() => setReject(null)} onDone={async t => { await post(`/vendor/${v.id}/orders/${reject.id}/reject`, { note: t }); await live.reload() }}><p>The customer is refunded in full.</p></Ask>}</div>
}
function History({ vid }: { vid: string }) {
  const live = useLive<any[]>(`/vendor/${vid}/orders?done=1`, ['order'])
  return <Load live={live}>{l => l.length ? <div className="tbl"><table><thead><tr><th>Order</th><th>Paid</th><th>Items</th><th>Status</th><th className="r">You earned</th></tr></thead><tbody>{l.map(o => <tr key={o.id}><td><b>{o.code}</b></td><td className="num">{when(o.paid_at)}</td><td>{o.items.map((i: any) => `${i.qty} x ${i.name}`).join(', ')}</td><td><Status s={o.status} /></td><td className="r num">{o.status === 'delivered' ? ghs(o.vendor_payable) : ''}</td></tr>)}</tbody></table></div> : <div className="card"><Empty title="No past orders" /></div>}</Load>
}
function Money({ vid }: { vid: string }) {
  const live = useLive(`/vendor/${vid}/earnings`), prof = useLive('/vendor/' + vid, [], 0)
  return <Load live={live}>{d => <div className="stack"><div className="kpis"><div className="kpi"><b className="num">{ghs(d.owed)}</b><span>Owed to you now</span></div><div className="kpi"><b className="num">{d.days.reduce((n: number, x: any) => n + x.orders, 0)}</b><span>Orders delivered, 30 days</span></div><div className="kpi"><b className="num">{ghs(d.days.reduce((n: number, x: any) => n + x.earned, 0))}</b><span>Earned, 30 days</span></div></div>
    {d.days.length > 0 && <div className="tbl"><table><thead><tr><th>Day</th><th className="r">Orders</th><th className="r">Earned</th></tr></thead><tbody>{d.days.map((x: any) => <tr key={x.day}><td>{x.day}</td><td className="r num">{x.orders}</td><td className="r num">{ghs(x.earned)}</td></tr>)}</tbody></table></div>}
    <Settled list={d.settlements} />{prof.data && <PayoutForm value={prof.data.payout} path={`/vendor/${vid}/payout`} />}</div>}</Load>
}
function Settings({ vid }: { vid: string }) {
  const live = useLive('/vendor/' + vid, [], 0)
  return <Load live={live}>{v => <div className="stack"><Profile v={v} reload={live.reload} /><HoursForm v={v} /></div>}</Load>
}
function Profile({ v, reload }: { v: any; reload(): void }) {
  const { toast } = useApp(), [cu, setCu] = useState<string[]>(v.cuisines), [cover, setCover] = useState<string | null>(v.cover_url), { error, go } = useAction()
  return <section className="card"><h2 style={{ marginBottom: 12 }}>Profile</h2><Form label="Save profile" onSubmit={async d => { await put('/vendor/' + v.id, { description: d.description, phone: d.phone, address: d.address, cuisines: cu, cover_url: cover, prep_minutes: Number(d.prep), min_order: Math.round(Number(d.min) * 100) }); toast('Profile saved'); reload() }}>
    <label className="field">In a sentence<input name="description" maxLength={300} defaultValue={v.description} /></label><div className="grid2"><label className="field">Phone<input name="phone" required defaultValue={v.phone} /></label><label className="field">Cooking time (minutes)<input name="prep" type="number" min={5} max={180} required defaultValue={v.prep_minutes} /></label><label className="field">Minimum order (GH₵)<input name="min" type="number" min={0} step="0.01" required defaultValue={v.min_order / 100} /></label></div><label className="field">Address<input name="address" required defaultValue={v.address} /></label>
    <div className="field">What you cook<CuisinePick value={cu} set={setCu} /></div><div className="field">Cover photo{cover && <img src={cover} alt="" style={{ borderRadius: 14, maxHeight: 160, objectFit: 'cover', width: '100%' }} />}<input type="file" accept="image/*" onChange={e => { const f = e.target.files?.[0]; if (f) void go(async () => setCover(await uploadImage(v.id, f))) }} />{cover && <button type="button" className="btn sm" onClick={() => setCover(null)}>Remove photo</button>}{error && <Note alert>{error.message}</Note>}</div></Form></section>
}
function HoursForm({ v }: { v: any }) {
  const { toast } = useApp()
  return <section className="card"><h2 style={{ marginBottom: 12 }}>Opening hours</h2><Form label="Save hours" onSubmit={async d => {
    const m = (t: string) => { const [h, x] = t.split(':').map(Number); return h * 60 + x }
    await put(`/vendor/${v.id}/hours`, DAYS.flatMap((_, i) => d['on' + i] ? [{ dow: i, open_min: m(d['o' + i]), close_min: m(d['c' + i]) === 1439 ? 1440 : m(d['c' + i]) }] : [])); toast('Hours saved')
  }}>{DAYS.map((n, i) => { const h = v.hours.find((x: any) => x.dow === i); return <div key={n} className="row between"><label className="check" style={{ width: 150 }}><input type="checkbox" name={'on' + i} defaultChecked={!!h} />{n}</label><span className="row"><input className="input" style={{ width: 130 }} type="time" name={'o' + i} defaultValue={h ? hhmm(h.open_min) : '09:00'} aria-label={n + ' opens'} /><span>to</span><input className="input" style={{ width: 130 }} type="time" name={'c' + i} defaultValue={h ? (h.close_min === 1440 ? '23:59' : hhmm(h.close_min)) : '21:00'} aria-label={n + ' closes'} /></span></div> })}<p className="small muted">A closing time earlier than opening means after midnight.</p></Form></section>
}
