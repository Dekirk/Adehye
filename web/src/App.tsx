import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
import { Link, Navigate, NavLink, Route, Routes, useLocation } from 'react-router'
import { BRAND } from '../../shared/brand.ts'
import { useLive } from './lib/api.ts'
import { useApp } from './lib/state.tsx'
import { Icon, Mark } from './components/art.tsx'
import { Empty, Skeletons } from './components/ui.tsx'
import { PlaceSheet } from './components/place.tsx'
import { Home } from './pages/home.tsx'
import { Restaurant } from './pages/restaurant.tsx'
import { Basket } from './pages/basket.tsx'
import { Orders, OrderPage, PayReturn } from './pages/orders.tsx'
import { Login, Register, Reset, Verify } from './pages/auth.tsx'
import { Account, Notifications } from './pages/account.tsx'
import { Support, SupportCase } from './pages/support.tsx'
import { Legal } from './pages/legal.tsx'
import { JoinRider, JoinVendor } from './pages/join.tsx'

const Vendor = lazy(() => import('./pages/vendor.tsx'))
const Rider = lazy(() => import('./pages/rider.tsx'))
const Admin = lazy(() => import('./pages/admin.tsx'))

function Guard({ children, verified }: { children: ReactNode; verified?: boolean }) {
  const { user, ready } = useApp(), loc = useLocation()
  if (!ready) return <div className="wrap" style={{ paddingTop: 20 }}><Skeletons /></div>
  if (!user) return <Navigate to={'/login?next=' + encodeURIComponent(loc.pathname + loc.search)} replace />
  if (verified && !user.verified) return <Navigate to={'/verify?next=' + encodeURIComponent(loc.pathname)} replace />
  return children
}
export function App() {
  const { user, cartCount, place, offline, config } = useApp()
  const loc = useLocation()
  const [pick, setPick] = useState(false)
  const notes = useLive<any[]>(user ? '/notifications' : null, ['notification'], 60)
  const unread = notes.data?.filter(n => !n.read_at).length ?? 0
  const work = /^\/(vendor|rider|admin)(\/|$)/.test(loc.pathname)
  useEffect(() => { window.scrollTo(0, 0) }, [loc.pathname])
  useEffect(() => { if (loc.pathname === '/notifications') void notes.reload() }, [loc.pathname])
  const tabs: [string, string, string, number][] = [['/', 'home', 'Home', 0], ['/basket', 'bag', 'Basket', cartCount], ['/orders', 'list', 'Orders', 0], ['/account', 'user', 'Account', 0]]
  return <>
    <header className="top"><div className="wrap">
      <Link to="/" className="logo" aria-label={BRAND.name + ' home'}><Mark />{BRAND.name}</Link>
      {!work && <button className="place grow" style={{ flex: '0 1 auto' }} onClick={() => setPick(true)}><Icon n="pin" size={18} /><span>{place?.label ?? 'Set location'}</span></button>}
      <nav className="topnav" aria-label="Main">
        {user?.vendorIds.length ? <NavLink to="/vendor" className={({ isActive }) => isActive ? 'on' : ''}><Icon n="shop" size={19} />Restaurant</NavLink> : null}
        {user?.rider === 'approved' ? <NavLink to="/rider" className={({ isActive }) => isActive ? 'on' : ''}><Icon n="bike" size={19} />Ride</NavLink> : null}
        {user?.roles.length ? <NavLink to="/admin" className={({ isActive }) => isActive ? 'on' : ''}><Icon n="crown" size={19} />Admin</NavLink> : null}
        <NavLink to="/orders" className={({ isActive }) => isActive ? 'on' : ''}><Icon n="list" size={19} />Orders</NavLink>
        <NavLink to="/basket" className={({ isActive }) => isActive ? 'on' : ''}><Icon n="bag" size={19} />Basket{cartCount > 0 && <span className="count num">{cartCount}</span>}</NavLink>
        <NavLink to={user ? '/account' : '/login'} className={({ isActive }) => isActive ? 'on' : ''}><Icon n="user" size={19} />{user ? user.name.split(' ')[0] : 'Sign in'}</NavLink>
      </nav>
      <span className="bell">{user && <Link to="/notifications" className="iconbtn" aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}><Icon n="bell" />{unread > 0 && <span className="count num">{unread > 9 ? '9+' : unread}</span>}</Link>}</span>
    </div></header>
    <div className="weave" aria-hidden="true" />
    {offline && <div className="note alert" style={{ borderRadius: 0, justifyContent: 'center' }} role="status">You are offline. Menus you have opened still work; ordering and payment need a connection.</div>}
    {config && config.payments === 'sandbox' && config.env === 'staging' && <div style={{ background: '#fff', textAlign: 'center', fontSize: '.85rem', padding: '5px 12px', fontWeight: 600 }}>Staging: sample data only, no real money</div>}
    <main><Suspense fallback={<div className="wrap" style={{ paddingTop: 20 }}><Skeletons /></div>}><Routes>
      <Route path="/" element={<Home onPlace={() => setPick(true)} />} />
      <Route path="/r/:slug" element={<Restaurant />} />
      <Route path="/basket" element={<Basket />} />
      <Route path="/orders" element={<Guard><Orders /></Guard>} />
      <Route path="/orders/:id" element={<Guard><OrderPage /></Guard>} />
      <Route path="/pay/return" element={<Guard><PayReturn /></Guard>} />
      <Route path="/login" element={<Login />} /><Route path="/register" element={<Register />} /><Route path="/reset" element={<Reset />} />
      <Route path="/verify" element={<Guard><Verify /></Guard>} />
      <Route path="/account" element={<Guard><Account /></Guard>} />
      <Route path="/notifications" element={<Guard><Notifications reload={notes.reload} items={notes.data} /></Guard>} />
      <Route path="/support" element={<Guard><Support /></Guard>} /><Route path="/support/:id" element={<Guard><SupportCase /></Guard>} />
      <Route path="/join/restaurant" element={<Guard verified><JoinVendor /></Guard>} /><Route path="/join/rider" element={<Guard verified><JoinRider /></Guard>} />
      <Route path="/legal/:doc" element={<Legal />} />
      <Route path="/vendor/*" element={<Guard verified><Vendor /></Guard>} />
      <Route path="/rider/*" element={<Guard verified><Rider /></Guard>} />
      <Route path="/admin/*" element={<Guard><Admin /></Guard>} />
      <Route path="*" element={<div className="wrap narrow" style={{ paddingTop: 24 }}><div className="card"><Empty title="Page not found"><Link className="btn gold" to="/">Find food</Link></Empty></div></div>} />
    </Routes></Suspense></main>
    {!work && loc.pathname === '/' && <footer className="foot"><div className="wrap">
      <span className="logo"><Mark />{BRAND.name}</span><p>{BRAND.tagline}, delivered across {BRAND.city}.</p>
      <div className="row" style={{ gap: 20 }}><Link to="/join/restaurant">Add your restaurant</Link><Link to="/join/rider">Ride with us</Link><Link to="/support">Support</Link><Link to="/legal/privacy">Privacy</Link><Link to="/legal/terms">Terms</Link><Link to="/legal/refunds">Refunds</Link></div>
    </div></footer>}
    <nav className="tabs" aria-label="Main">
      {(work ? workTabs(user) : tabs).map(([to, icon, label, n]) => <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => isActive ? 'on' : ''}><Icon n={icon} />{label}{n > 0 && <span className="count num">{n}</span>}</NavLink>)}
    </nav>
    {pick && <PlaceSheet onClose={() => setPick(false)} />}
  </>
}
function workTabs(u: ReturnType<typeof useApp>['user']): [string, string, string, number][] {
  const t: [string, string, string, number][] = [['/', 'home', 'Food', 0]]
  if (u?.vendorIds.length) t.push(['/vendor', 'shop', 'Restaurant', 0])
  if (u?.rider === 'approved') t.push(['/rider', 'bike', 'Ride', 0])
  if (u?.roles.length) t.push(['/admin', 'crown', 'Admin', 0])
  t.push(['/account', 'user', 'Account', 0])
  return t
}
