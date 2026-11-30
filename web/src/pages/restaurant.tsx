import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import { ghs } from '../../../shared/domain.ts'
import { useLive } from '../lib/api.ts'
import { useApp, type Line } from '../lib/state.tsx'
import { Dish, Icon } from '../components/art.tsx'
import { Failed, Note, Sheet, Skeletons, Stepper, when } from '../components/ui.tsx'

export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
export const hhmm = (m: number) => `${String(Math.floor((m % 1440) / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`

export function Restaurant() {
  const { slug } = useParams()
  const { cart, setCart, cartCount, toast } = useApp()
  const live = useLive('/catalogue/' + slug, [], 60)
  const [item, setItem] = useState<any>(null), [info, setInfo] = useState(false), [swap, setSwap] = useState<Line | null>(null)
  const v = live.data
  useEffect(() => { if (v) document.title = v.name }, [v?.name])
  if (!v) return <div className="wrap" style={{ paddingTop: 20 }}>{live.error ? <div className="card"><Failed error={live.error} retry={live.reload} /></div> : <Skeletons h={160} />}</div>

  function add(line: Line) {
    if (cart && cart.vendorId !== v.id && cart.lines.length) return setSwap(line)
    const lines = cart?.vendorId === v.id ? [...cart!.lines] : []
    const i = lines.findIndex(l => l.itemId === line.itemId && l.note === line.note)
    if (i >= 0) lines[i] = { ...lines[i], qty: Math.min(50, lines[i].qty + line.qty) }; else lines.push(line)
    setCart({ vendorId: v.id, vendor: v.name, slug: v.slug, lines })
    toast('Added to basket')
  }
  const groups = [...v.categories.map((c: any) => ({ ...c, items: v.items.filter((i: any) => i.category_id === c.id) })), { id: 'other', name: v.categories.length ? 'More' : 'Menu', items: v.items.filter((i: any) => !i.category_id) }].filter(g => g.items.length)
  const mine = cart?.vendorId === v.id
  return <>
    <section className="vhead">{!v.cover_url && <Dish text={v.cuisines[0] ?? v.name} />}<div className="wrap stack tight" style={{ position: 'relative' }}>
      <Link to="/" className="row" style={{ textDecoration: 'none', fontWeight: 650, minHeight: 44 }}><Icon n="back" size={20} />All restaurants</Link>
      {v.cover_url && <img className="cover" src={v.cover_url} alt="" />}
      <h1>{v.name}</h1>
      {v.description && <p className="desc" style={{ fontWeight: 500 }}>{v.description}</p>}
      <div className="row num" style={{ marginTop: 8 }}>
        <span className={'pill ' + (v.open ? '' : 'black')}>{v.open ? 'Open now' : 'Closed'}</span>
        {v.rating.avg && <span className="pill"><Icon n="star" size={14} fill />{v.rating.avg} ({v.rating.n})</span>}
        <span className="pill"><Icon n="clock" size={14} />{v.prep_minutes} min to cook</span><span className="pill"><Icon n="bike" size={14} />From {ghs(v.base_fee)}</span>
        <button className="pill" style={{ cursor: 'pointer', minHeight: 32 }} onClick={() => setInfo(true)}>Hours and info</button>
      </div>
    </div></section>
    <div className="ground" style={{ paddingTop: 10, paddingBottom: 110 }}><div className="wrap">
      {groups.length > 1 && <div className="catbar"><div className="chips">{groups.map(g => <a key={g.id} className="chip" href={'#c-' + g.id}>{g.name}</a>)}</div></div>}
      {!v.open && <div style={{ margin: '12px 0' }}><Note>{v.name} is closed right now. You can look through the menu and come back when it opens.</Note></div>}
      {v.min_order > 0 && <p className="small" style={{ margin: '10px 0' }}>Minimum order {ghs(v.min_order)}</p>}
      {groups.map(g => <section key={g.id} id={'c-' + g.id} className="card" style={{ marginTop: 14 }}><h2>{g.name}</h2><div className="items">{g.items.map((i: any) => {
        const out = !i.available || i.stock === 0
        return <button key={i.id} className="item" disabled={out} onClick={() => setItem(i)}>
          <span className="stack tight"><h3>{i.name}</h3>{i.description && <span className="small muted clamp">{i.description}</span>}<b className="num">{ghs(i.price)}</b>{out ? <span className="small">Sold out</span> : i.stock !== null && i.stock <= 5 ? <span className="small">Only {i.stock} left</span> : null}</span>
          <span className="pic">{i.image_url ? <img src={i.image_url} alt="" loading="lazy" /> : <Dish text={i.name} />}{!out && <span className="add"><Icon n="plus" size={18} /></span>}</span>
        </button>
      })}</div></section>)}
      {!groups.length && <p style={{ padding: '30px 0' }}>This restaurant has not added its menu yet.</p>}
    </div></div>
    {mine && cartCount > 0 && <div className="cartbar"><Link to="/basket" className="btn black"><span>View basket ({cartCount})</span><span className="num">{ghs(cart!.lines.reduce((n, l) => n + l.price * l.qty, 0))}</span></Link></div>}
    {item && <ItemSheet item={item} open={v.open} onClose={() => setItem(null)} onAdd={(qty, note) => { add({ itemId: item.id, name: item.name, price: item.price, qty, note }); setItem(null) }} />}
    {swap && <Sheet title="Start a new basket?" onClose={() => setSwap(null)}><p>Your basket has food from {cart!.vendor}. Each order comes from one restaurant.</p>
      <button className="btn black" onClick={() => { setCart({ vendorId: v.id, vendor: v.name, slug: v.slug, lines: [swap] }); setSwap(null); toast('New basket started') }}>Empty it and add this</button><button className="btn" onClick={() => setSwap(null)}>Keep my {cart!.vendor} basket</button></Sheet>}
    {info && <Sheet title={v.name} onClose={() => setInfo(false)}><p>{v.address}</p><a className="btn" href={'tel:' + v.phone}><Icon n="phone" size={19} />{v.phone}</a>
      <div className="list">{DAYS.map((d, i) => { const h = v.hours.find((x: any) => x.dow === i); return <div key={d} className="row between"><span>{d}</span><span className="num">{h ? `${hhmm(h.open_min)} to ${hhmm(h.close_min)}` : 'Closed'}</span></div> })}</div>
      {v.reviews.length > 0 && <><h3>What people say</h3><div className="list">{v.reviews.map((r: any, i: number) => <div key={i}><b className="num">{r.rating} / 5</b> <span className="small muted">{when(r.created_at)}</span><p>{r.comment}</p></div>)}</div></>}</Sheet>}
  </>
}
function ItemSheet({ item, open, onClose, onAdd }: { item: any; open: boolean; onClose(): void; onAdd(qty: number, note: string): void }) {
  const [qty, setQty] = useState(1), [note, setNote] = useState('')
  return <Sheet title={item.name} onClose={onClose}>
    {item.image_url ? <img src={item.image_url} alt="" style={{ borderRadius: 16, maxHeight: 280, width: '100%', objectFit: 'cover' }} /> : <div style={{ background: 'var(--gold)', borderRadius: 16, display: 'grid', placeItems: 'center', padding: 16 }}><span style={{ width: 170 }}><Dish text={item.name} /></span></div>}
    {item.description && <p>{item.description}</p>}
    <label className="field">Anything the kitchen should know?<input maxLength={140} value={note} onChange={e => setNote(e.target.value)} placeholder="Less pepper, extra shito" /></label>
    <div className="row between"><Stepper n={qty} set={setQty} min={1} max={Math.min(50, item.stock ?? 50)} /><button className="btn gold grow" disabled={!open} onClick={() => onAdd(qty, note.trim())}>{open ? `Add for ${ghs(item.price * qty)}` : 'Closed right now'}</button></div>
  </Sheet>
}
