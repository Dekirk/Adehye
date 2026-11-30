import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { BRAND } from '../../../shared/brand.ts'
import { post, useLive } from '../lib/api.ts'
import { Icon } from '../components/art.tsx'
import { Empty, Form, Load, Status, when } from '../components/ui.tsx'
import { HelpSheet } from './orders.tsx'

export function Support() {
  const live = useLive<any[]>('/support', ['support'])
  const [open, setOpen] = useState(false)
  return <div className="wrap narrow stack" style={{ paddingTop: 20 }}><div className="row between"><h1>Support</h1><button className="btn" onClick={() => setOpen(true)}><Icon n="plus" size={19} />New case</button></div>
    {(BRAND.supportPhone || BRAND.supportEmail) && <section className="card row">{BRAND.supportPhone && <a className="btn" href={'tel:' + BRAND.supportPhone}><Icon n="phone" size={19} />{BRAND.supportPhone}</a>}{BRAND.supportEmail && <a className="btn" href={'mailto:' + BRAND.supportEmail}>{BRAND.supportEmail}</a>}</section>}
    <p>For a problem with an order, open the order and tap Get help so we can see it.</p>
    <section className="card"><Load live={live} h={70}>{l => l.length ? <div className="list">{l.map(s => <Link key={s.id} to={'/support/' + s.id} className="row between" style={{ textDecoration: 'none' }}><span><b>{s.subject}</b><br /><span className="small muted">{s.order_code ? `Order ${s.order_code}, ` : ''}{when(s.updated_at)}</span></span><Status s={s.status}>{s.status === 'closed' ? 'Closed' : s.status === 'pending' ? 'Replied' : 'With our team'}</Status></Link>)}</div> : <Empty title="No cases" text="If something goes wrong, we are here." />}</Load></section>
    {open && <HelpSheet orderId={null} onClose={() => setOpen(false)} />}</div>
}
export function Messages({ list }: { list: any[] }) {
  return <div className="stack">{list.map(m => <div key={m.id} style={{ justifySelf: m.from_staff ? 'start' : 'end', maxWidth: '85%', background: m.from_staff ? 'var(--gold-pale)' : 'var(--gold)', borderRadius: 16, padding: '11px 15px' }}><p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{m.body}</p><span className="small muted">{m.from_staff ? 'Support, ' : ''}{when(m.created_at)}</span></div>)}</div>
}
export function SupportCase() {
  const { id } = useParams()
  const live = useLive('/support/' + id, ['support'])
  const [n, setN] = useState(0)
  return <div className="wrap narrow stack" style={{ paddingTop: 20 }}><Link to="/support" className="row" style={{ textDecoration: 'none', fontWeight: 650 }}><Icon n="back" size={20} />All cases</Link><Load live={live}>{s => <><h1>{s.subject}</h1><section className="card stack"><Messages list={s.messages} />
    <Form key={n} label="Send" onSubmit={async d => { await post('/support/' + id, { message: d.message }); setN(n + 1); await live.reload() }}><label className="field">Reply<textarea name="message" required maxLength={2000} /></label></Form></section></>}</Load></div>
}
