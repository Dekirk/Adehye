import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { CUISINES, ghs } from '../../../shared/domain.ts'
import { BRAND } from '../../../shared/brand.ts'
import { useLive } from '../lib/api.ts'
import { useApp } from '../lib/state.tsx'
import { useInstall } from '../lib/pwa.ts'
import { Dish, Icon, Plate, Rings } from '../components/art.tsx'
import { Empty, Failed } from '../components/ui.tsx'

export function Home({ onPlace }: { onPlace(): void }) {
  const { place, favs, config } = useApp()
  const [text, setText] = useState(''), [q, setQ] = useState('')
  const [filter, setFilter] = useState<'all' | 'open' | 'fav' | 'fast'>('all')
  useEffect(() => { const t = setTimeout(() => setQ(text.trim()), 300); return () => clearTimeout(t) }, [text])
  const params = new URLSearchParams({ q, ...(place ? { lat: String(place.lat), lng: String(place.lng) } : {}) })
  const live = useLive<{ vendors: any[]; zones: any[] }>('/catalogue?' + params, [], 60)
  const all = live.data?.vendors
  const list = all?.filter(v => filter === 'all' || (filter === 'open' && v.open) || (filter === 'fav' && favs.includes(v.id)) || (filter === 'fast' && v.open && v.eta <= 40))
  const pictured = config?.photos.filter(p => p.kind === 'dish') ?? []
  return <>
    <section className="hero"><Rings className="rings" /><div className="wrap" style={{ position: 'relative' }}>
      <h1>Eat like royalty.</h1>
      <p className="lede">{BRAND.city}'s own kitchens, at your door. Follow your order from the fire to your gate.</p>
      <form className="find" role="search" onSubmit={e => { e.preventDefault(); setQ(text.trim()); document.getElementById('food')?.scrollIntoView() }}>
        <Icon n="search" /><label className="vh" htmlFor="find">Search food or restaurants</label>
        <input id="find" value={text} onChange={e => setText(e.target.value)} placeholder="Jollof, waakye, a restaurant" enterKeyHint="search" />
        <button className="btn black">Find food</button>
      </form>
      {!place && <button className="btn ghost" style={{ marginTop: 10 }} onClick={onPlace}><Icon n="target" size={19} />Set your location to see delivery prices</button>}
    </div></section>
    <div className="ground" id="food"><div className="wrap stack" style={{ gap: 22 }}>
      <div className="dishes" role="group" aria-label="Dishes">{pictured.map(p => <button key={p.id} aria-pressed={text === p.name} onClick={() => setText(text === p.name ? '' : p.name)}><Plate src={p.url} />{p.name}</button>)}</div>
      <div className="chips" role="group" aria-label="More dishes" style={{ marginTop: -8 }}>{CUISINES.filter(c => !pictured.some(p => p.name.toLowerCase() === c.toLowerCase())).map(c => <button key={c} className={'chip' + (text === c ? ' on' : '')} aria-pressed={text === c} onClick={() => setText(text === c ? '' : c)}>{c}</button>)}</div>
      <div className="row between"><h2>{q ? `Results for “${q}”` : place ? 'Delivering to you' : `Restaurants in ${BRAND.city}`}</h2>
        <div className="chips" role="group" aria-label="Filter">{([['all', 'All'], ['open', 'Open now'], ['fast', 'Under 40 min'], ['fav', 'Favourites']] as const).map(([k, l]) => <button key={k} className={'chip' + (filter === k ? ' on' : '')} aria-pressed={filter === k} onClick={() => setFilter(k)}>{l}</button>)}</div>
      </div>
      {live.error && !all ? <div className="card"><Failed error={live.error} retry={live.reload} /></div>
        : !list ? <div className="vendors">{[0, 1, 2].map(i => <div key={i} className="skel" style={{ minHeight: 210, borderRadius: 24 }} />)}</div>
          : list.length ? <div className="vendors">{list.map(v => <VendorCard key={v.id} v={v} q={q} />)}</div>
            : <div className="card">{q || filter !== 'all' ? <Empty title="Nothing matches" text="Try another dish, or clear the search."><button className="btn gold" onClick={() => { setText(''); setFilter('all') }}>Show everything</button></Empty>
              : place && live.data!.zones.length ? <Empty title="We are not in your area yet" text={`We deliver in ${live.data!.zones.map(z => z.name).join(', ')}. Try another location.`}><button className="btn gold" onClick={onPlace}>Change location</button></Empty>
                : <Empty title="No restaurants yet" text="The first kitchens are being signed up. Run one? Be the first on the list."><Link className="btn gold" to="/join/restaurant">Add your restaurant</Link></Empty>}</div>}
    </div></div>
    <section className="band" style={{ padding: '40px 0 48px' }}><div className="wrap stack" style={{ gap: 18 }}>
      <Install />
      <div className="joins">
        <div className="card"><Icon n="shop" size={34} /><h2>Own a kitchen?</h2><p>Reach more of {BRAND.city}. You keep control of your menu, stock and hours.</p><Link className="btn black" to="/join/restaurant">Add your restaurant</Link></div>
        <div className="card"><Icon n="bike" size={34} /><h2>Have a bike?</h2><p>Go online when you like. See the pay before you accept a delivery.</p><Link className="btn black" to="/join/rider">Ride with us</Link></div>
      </div>
    </div></section>
  </>
}
function VendorCard({ v, q }: { v: any; q: string }) {
  const { favs, toggleFav } = useApp()
  const fav = favs.includes(v.id)
  return <article style={{ position: 'relative' }}>
    <Link to={'/r/' + v.slug} className={'vcard' + (v.open ? '' : ' closed')}>
      <div className="pic">{v.cover_url ? <img src={v.cover_url} alt="" loading="lazy" /> : <><Dish text={v.cuisines[0] ?? v.name} /><b>{v.name}</b></>}{!v.open && <span className="pill black">Closed</span>}</div>
      <div><h3>{v.name}</h3>
        <div className="meta num">{v.rating && <span style={{ color: 'var(--ink)', fontWeight: 700 }}><Icon n="star" size={15} fill />{v.rating} ({v.reviews})</span>}<span><Icon n="bike" size={16} />{v.feeExact ? '' : 'From '}{ghs(v.fee)}</span><span><Icon n="clock" size={15} />{v.eta} min</span></div>
        {q && v.hits.length > 0 ? <p className="small muted clamp">{v.hits.map((h: any) => h.name).join(', ')}</p> : <p className="small muted clamp">{v.cuisines.join(', ')}</p>}
      </div>
    </Link>
    <button className="heart" style={{ position: 'absolute', right: 10, top: 10, width: 42, height: 42, border: 0, borderRadius: '50%', background: '#fff', display: 'grid', placeItems: 'center', cursor: 'pointer' }} aria-pressed={fav} aria-label={`${fav ? 'Remove' : 'Save'} ${v.name} as favourite`} onClick={() => toggleFav(v.id)}><Icon n="heart" size={20} fill={fav} /></button>
  </article>
}
function Install() {
  const i = useInstall()
  if (i.installed || (!i.can && !i.ios)) return null
  return <div className="card row between"><div><h3>Keep {BRAND.name} on your home screen</h3><p className="muted small">{i.ios ? 'In Safari, tap Share, then Add to Home Screen.' : 'Opens like an app and uses very little data.'}</p></div>{i.can && <button className="btn black" onClick={i.install}>Install app</button>}</div>
}
