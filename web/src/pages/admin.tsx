import { useEffect, useState } from 'react'
import { Link, Navigate, NavLink, Route, Routes } from 'react-router'
import { ghs } from '../../../shared/domain.ts'
import { post, put, useLive } from '../lib/api.ts'
import { useApp } from '../lib/state.tsx'
import { Icon } from '../components/art.tsx'
import { Empty, Form, Load, Note, Switch, useAction } from '../components/ui.tsx'
import { AdminOrders, AdminOrder } from './adminOrders.tsx'
import { AdminVendors, AdminRiders, AdminZones } from './adminPartners.tsx'
import { AdminRefunds, AdminMoney } from './adminMoney.tsx'
import { AdminPhotos } from './adminPhotos.tsx'
import { AdminSupport, AdminPeople, AdminSettings, AdminAudit } from './adminMore.tsx'

export default function Admin() {
  const { user } = useApp()
  if (!user?.roles.length) return <Navigate to="/" replace />
  if (!user.mfa) return <Mfa />
  const is = (r: string) => user.roles.includes('admin_super') || user.roles.includes(r)
  const nav: [string, string, string, boolean][] = [['', 'Overview', 'crown', true], ['orders', 'Orders', 'list', true], ['vendors', 'Restaurants', 'shop', true], ['riders', 'Riders', 'bike', true], ['zones', 'Zones', 'pin', true], ['pictures', 'Pictures', 'photo', true], ['refunds', 'Refunds', 'back', true], ['money', 'Money', 'money', is('admin_finance')], ['support', 'Support', 'chat', true], ['people', 'People', 'user', is('admin_ops')], ['settings', 'Settings', 'lock', true], ['audit', 'Audit log', 'clock', true]]
  return <div className="wrap" style={{ maxWidth: 1320 }}><div className="shell admin"><nav className="side-nav" aria-label="Administration">{nav.filter(n => n[3]).map(([p, t, i]) => <NavLink key={p} end={!p} to={p ? '/admin/' + p : '/admin'} className={({ isActive }) => isActive ? 'on' : ''}><Icon n={i} size={19} />{t}</NavLink>)}</nav>
    <div><Routes><Route index element={<Overview />} /><Route path="orders" element={<AdminOrders />} /><Route path="orders/:id" element={<AdminOrder />} /><Route path="vendors" element={<AdminVendors />} /><Route path="riders" element={<AdminRiders />} /><Route path="zones" element={<AdminZones />} /><Route path="pictures" element={<AdminPhotos />} /><Route path="refunds" element={<AdminRefunds />} /><Route path="money" element={<AdminMoney />} /><Route path="support" element={<AdminSupport />} /><Route path="people" element={<AdminPeople />} /><Route path="settings" element={<AdminSettings />} /><Route path="audit" element={<AdminAudit />} /></Routes></div></div></div>
}
function Mfa() {
  const { user, refresh } = useApp()
  const [setup, setSetup] = useState<{ secret: string; qr: string } | null>(null), { error, go } = useAction()
  useEffect(() => {
    if (!user!.mfaEnabled) void go(async () => { const s = await post('/auth/mfa/setup'); const QR = await import('qrcode'); setSetup({ secret: s.secret, qr: await QR.toDataURL(s.uri, { margin: 1, width: 220, color: { dark: '#14110a' } }) }) })
  }, [])
  return <div className="wrap narrow" style={{ paddingTop: 20 }}><section className="card stack" style={{ maxWidth: 460 }}><h1>{user!.mfaEnabled ? 'Two-step verification' : 'Secure your account'}</h1>
    {!user!.mfaEnabled && <><p>Administrators use an authenticator app. Scan this with Google Authenticator, Microsoft Authenticator or similar.</p>{setup && <><img src={setup.qr} alt="QR code for your authenticator app" width={220} height={220} /><p className="small">Or type this key: <b style={{ overflowWrap: 'anywhere' }}>{setup.secret}</b></p></>}</>}{error && <Note alert>{error.message}</Note>}
    <Form label="Continue" tone="black" onSubmit={async d => { await post('/auth/mfa/verify', { code: d.code }); await refresh() }}><label className="field">6-digit code<input name="code" required inputMode="numeric" pattern="\d{6}" maxLength={6} autoComplete="one-time-code" /></label></Form></section></div>
}
const pct = (a: number, b: number) => b ? Math.round((a / b) * 100) + '%' : 'None yet'
function Overview() {
  const [days, setDays] = useState(7)
  const live = useLive('/admin/overview?days=' + days, ['order', 'refund', 'support', 'notification'], 30), cfg = useLive('/admin/settings', [], 0)
  const { go, busy, error } = useAction()
  return <div className="stack"><div className="row between"><h1>Overview</h1><div className="chips">{[1, 7, 30].map(d => <button key={d} className={'chip' + (d === days ? ' on' : '')} onClick={() => setDays(d)}>{d === 1 ? 'Today' : d + ' days'}</button>)}</div></div>
    {cfg.data && <div className="card row between" style={cfg.data.checkout_paused ? { background: 'var(--ink)', color: '#fff' } : {}}><Switch on={!cfg.data.checkout_paused} disabled={busy} onChange={on => go(async () => { await put('/admin/settings', { checkout_paused: !on }); await cfg.reload() })}>{cfg.data.checkout_paused ? 'Checkout is paused' : 'Checkout is open'}</Switch><span className="small">{cfg.data.checkout_paused ? 'Active orders continue. No new orders.' : 'Pause if payments, access or dispatch fail.'}</span></div>}{error && <Note alert>{error.message}</Note>}
    <Load live={live}>{d => {
      const k = d.kpi, q = d.queue, live2 = Object.fromEntries(d.live.map((x: any) => [x.status, x.n]))
      const todo: [string, number, string][] = [['Payment mismatches', q.mismatches, 'money'], ['Orders needing a rider', q.dispatch, 'orders?f=manual'], ['Refunds to decide', q.refunds, 'refunds'], ['Open support cases', q.support, 'support'], ['Restaurant applications', q.vendors, 'vendors'], ['Rider applications', q.riders, 'riders']]
      const max = Math.max(1, ...d.daily.map((x: any) => x.delivered))
      return <>
        <div className="kpis">{[['Paid orders', k.paid, ''], ['Accepted orders delivered', pct(k.delivered, k.accepted_closed), 'Target 90%'], ['Delivered in time', pct(k.on_time, k.delivered), 'Target 85%'], ['Order value delivered', ghs(k.gmv), ''], ['Contribution', ghs(d.contribution), k.delivered ? ghs(Math.round(d.contribution / k.delivered)) + ' per order' : 'Must be positive'], ['Average minutes', k.delivered ? k.avg_minutes : 'None yet', 'Payment to door']].map(([l, v, t]) => <div className="kpi" key={l}><b className="num">{v}</b><span>{l}</span>{t && <em>{t}</em>}</div>)}</div>
        <div className="two"><section className="card"><h2>Delivered per day</h2>{k.delivered ? <div role="img" aria-label={d.daily.map((x: any) => `${x.day}: ${x.delivered}`).join(', ')} style={{ display: 'flex', alignItems: 'flex-end', gap: 4, height: 180, marginTop: 14 }}>{d.daily.map((x: any) => <div key={x.day} title={`${x.day}: ${x.delivered}`} style={{ flex: 1, minWidth: 0, display: 'grid', alignContent: 'end', height: '100%', textAlign: 'center' }}>{days <= 7 && <b className="small num">{x.delivered || ''}</b>}<div style={{ height: Math.max(2, (x.delivered / max) * 120), background: x.delivered ? 'var(--gold)' : 'var(--line)', border: x.delivered ? '2px solid var(--ink)' : 0, borderRadius: '6px 6px 0 0' }} />{days <= 7 && <span className="small muted num">{x.day.slice(8)}</span>}</div>)}</div> : <p className="muted" style={{ marginTop: 10 }}>No deliveries in this period.</p>}
          <div className="row" style={{ marginTop: 16 }}>{[['paid', 'Waiting'], ['accepted', 'Accepted'], ['preparing', 'Cooking'], ['ready', 'Ready'], ['picked_up', 'On the way']].map(([s, l]) => <span key={s} className={'pill num ' + (live2[s] ? 'gold' : '')}>{l} {live2[s] ?? 0}</span>)}<span className="pill num">Riders online {q.riders_online}</span></div></section>
          <section className="card"><h2>Needs attention</h2>{todo.some(t => t[1]) ? <div className="list">{todo.filter(t => t[1]).map(([l, n, to]) => <Link key={l} className="todo" to={'/admin/' + to}><span>{l}</span><span className="count num">{n}</span></Link>)}</div> : <Empty title="All clear" />}</section></div>
      </>
    }}</Load></div>
}
