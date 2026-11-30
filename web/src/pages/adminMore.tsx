import { useState } from 'react'
import { Link } from 'react-router'
import { get, post, put, useLive } from '../lib/api.ts'
import { useApp } from '../lib/state.tsx'
import { Ask, Empty, Form, Load, Note, Sheet, Status, Switch, useAction, when } from '../components/ui.tsx'
import { Messages } from './support.tsx'

export function AdminSupport() {
  const live = useLive<any[]>('/admin/support', ['support', 'notification'])
  const [c, setC] = useState<any>(null)
  const open = async (s: any) => setC({ ...s, messages: (await get('/support/' + s.id)).messages })
  return <div className="stack"><h1>Support</h1><section className="card"><Load live={live}>{l => l.length ? <div className="list">{l.map(s => <div key={s.id} className="row between"><span><b>{s.subject}</b> {s.wants_refund && <span className="pill">Wants refund</span>}<br /><span className="small muted">{s.full_name}, {s.phone}{s.code && <>, order <Link to={'/admin/orders/' + s.order_id}>{s.code}</Link></>}, {when(s.updated_at)}</span></span><span className="row"><Status s={s.status} /><button className="btn sm" onClick={() => open(s)}>Open</button></span></div>)}</div> : <Empty title="No cases" />}</Load></section>
    {c && <Sheet title={c.subject} onClose={() => setC(null)}><Messages list={c.messages} /><Form label="Send" tone="black" onSubmit={async d => { await post('/admin/support/' + c.id, { message: d.message, status: d.status }); setC(null); await live.reload() }}><label className="field">Reply<textarea name="message" maxLength={2000} /></label><label className="field">Then set to<select name="status" defaultValue="pending"><option value="pending">Waiting for customer</option><option value="open">Open</option><option value="closed">Closed</option></select></label></Form></Sheet>}</div>
}
const ROLES: [string, string][] = [['admin_super', 'Super'], ['admin_ops', 'Operations'], ['admin_finance', 'Finance']]
export function AdminPeople() {
  const [q, setQ] = useState(''), { user } = useApp(), { busy, error, go } = useAction()
  const live = useLive<any[]>('/admin/people?q=' + encodeURIComponent(q), [], 0)
  const [sus, setSus] = useState<any>(null)
  const sup = user!.roles.includes('admin_super')
  return <div className="stack"><h1>People</h1><form className="row" onSubmit={e => { e.preventDefault(); setQ(String(new FormData(e.currentTarget).get('q'))) }}><input className="input" style={{ maxWidth: 320 }} name="q" placeholder="Name, email or phone" aria-label="Search people" /><button className="btn">Search</button></form>{q.length < 3 && <p className="small">Showing staff. Search with three or more letters to find anyone.</p>}{error && <Note alert>{error.message}</Note>}
    <Load live={live}>{l => <div className="tbl"><table><thead><tr><th>Person</th><th>Status</th><th>Staff roles</th><th /></tr></thead><tbody>{l.map(u => <tr key={u.id}><td><b>{u.full_name}</b><br /><span className="small muted">{u.email}, {u.phone}</span></td><td><Status s={u.status} /></td><td><span className="row">{ROLES.map(([r, n]) => { const has = u.roles.includes(r); return sup ? <button key={r} className={'pill ' + (has ? 'gold' : '')} style={{ cursor: 'pointer', minHeight: 34 }} aria-pressed={has} disabled={busy} onClick={() => go(async () => { await post(`/admin/people/${u.id}/roles`, { role: r, grant: !has }); await live.reload() }, 'Roles updated')}>{n}</button> : has ? <span key={r} className="pill gold">{n}</span> : null })}</span></td><td className="r">{u.id !== user!.id && u.status !== 'deleted' && <button className="btn sm" onClick={() => setSus(u)}>{u.status === 'active' ? 'Suspend' : 'Restore'}</button>}</td></tr>)}</tbody></table></div>}</Load>
    {sus && <Ask title={`${sus.status === 'active' ? 'Suspend' : 'Restore'} ${sus.full_name}?`} label="Reason" min={5} action="Confirm" onClose={() => setSus(null)} onDone={async t => { await post(`/admin/people/${sus.id}/status`, { status: sus.status === 'active' ? 'suspended' : 'active', reason: t }); await live.reload() }} />}</div>
}
export function AdminSettings() {
  const live = useLive('/admin/settings', [], 0), { user, toast } = useApp()
  const [dual, setDual] = useState<boolean | null>(null)
  if (!user!.roles.includes('admin_super')) return <div className="card"><Empty title="Super administrators only" /></div>
  return <div className="stack"><h1>Settings</h1><Load live={live}>{s => <section className="card"><Form label="Save settings" tone="black" onSubmit={async d => {
    const n = (k: string, m = 1) => Math.round(Number(d[k]) * m)
    await put('/admin/settings', { commission_bps: n('com', 100), rider_share_bps: n('rs', 100), service_fee: n('sf', 100), offer_seconds: n('os'), offer_rounds: n('or'), vendor_accept_minutes: n('va'), payment_expiry_minutes: n('pe'), location_retention_days: n('lr'), tax_note: d.tax, dual_approval: dual ?? s.dual_approval }); toast('Settings saved'); await live.reload()
  }}><h2>Prices</h2><div className="grid2"><label className="field">Commission (%)<input name="com" type="number" step="0.01" min={0} max={50} required defaultValue={s.commission_bps / 100} /></label><label className="field">Rider share of delivery fee (%)<input name="rs" type="number" step="0.01" min={0} max={100} required defaultValue={s.rider_share_bps / 100} /></label><label className="field">Service fee (GH₵)<input name="sf" type="number" step="0.01" min={0} required defaultValue={s.service_fee / 100} /></label></div><label className="field">Tax note shown at checkout<input name="tax" maxLength={200} defaultValue={s.tax_note} /></label>
    <h2>Timing</h2><div className="grid2"><label className="field">Rider offer (seconds)<input name="os" type="number" min={15} max={600} required defaultValue={s.offer_seconds} /></label><label className="field">Offer rounds before manual dispatch<input name="or" type="number" min={1} max={20} required defaultValue={s.offer_rounds} /></label><label className="field">Restaurant must answer within (minutes)<input name="va" type="number" min={2} max={120} required defaultValue={s.vendor_accept_minutes} /></label><label className="field">Unpaid orders expire after (minutes)<input name="pe" type="number" min={10} max={240} required defaultValue={s.payment_expiry_minutes} /></label><label className="field">Keep rider locations (days)<input name="lr" type="number" min={1} max={365} required defaultValue={s.location_retention_days} /></label></div>
    <h2>Control</h2><Switch on={dual ?? s.dual_approval} onChange={setDual}>A second person approves refunds and payouts</Switch></Form></section>}</Load></div>
}
export function AdminAudit() {
  const live = useLive<any[]>('/admin/audit')
  return <div className="stack"><h1>Audit log</h1><Load live={live}>{l => <div className="tbl"><table><thead><tr><th>When</th><th>Who</th><th>Action</th><th>Detail</th></tr></thead><tbody>{l.map(a => <tr key={a.id}><td className="num" style={{ whiteSpace: 'nowrap' }}>{when(a.created_at)}</td><td>{a.actor}</td><td><b>{a.action}</b></td><td className="small" style={{ overflowWrap: 'anywhere', minWidth: 200 }}>{Object.keys(a.detail).length ? JSON.stringify(a.detail) : ''}</td></tr>)}</tbody></table></div>}</Load></div>
}
