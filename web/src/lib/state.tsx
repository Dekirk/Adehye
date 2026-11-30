import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { connectLive, get, setFastPoll } from './api.ts'

export interface User { id: string; email: string; phone: string; name: string; verified: boolean; mfa: boolean; mfaEnabled: boolean; roles: string[]; vendorIds: string[]; rider: string | null }
export interface SitePhoto { id: string; kind: 'hero' | 'dish'; name: string; keywords: string[]; url: string; sort: number }
export interface Config { photos: SitePhoto[]; env: string; vapid: string; tileUrl: string; payments: string; live: 'stream' | 'poll' }
export interface Place { label: string; lat: number; lng: number }
export interface Line { itemId: string; name: string; price: number; qty: number; note: string }
export interface Cart { vendorId: string; vendor: string; slug: string; lines: Line[] }

const read = <T,>(k: string): T | null => { try { return JSON.parse(localStorage.getItem(k) ?? 'null') } catch { return null } }
const write = (k: string, v: unknown) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)) } catch { /* private mode */ } }
function useStored<T>(k: string) {
  const [v, set] = useState<T | null>(() => read<T>(k))
  return [v, useCallback((n: T | null) => { set(n); write(k, n) }, [k])] as const
}
interface App {
  user: User | null; ready: boolean; offline: boolean; refresh(): Promise<User | null>; config: Config | null; refreshConfig(): Promise<void>
  place: Place | null; setPlace(p: Place | null): void
  cart: Cart | null; setCart(c: Cart | null): void; cartCount: number
  favs: string[]; toggleFav(id: string): void
  toast(m: string): void
}
const Ctx = createContext<App>(null!)
export const useApp = () => useContext(Ctx)

export function AppProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [ready, setReady] = useState(false)
  const [config, setConfig] = useState<Config | null>(null)
  const [offline, setOffline] = useState(!navigator.onLine)
  const [place, setPlace] = useStored<Place>('place')
  const [cart, setCart] = useStored<Cart>('cart')
  const [favs, setFavs] = useStored<string[]>('favs')
  const [msg, setMsg] = useState('')
  const refresh = useCallback(async () => {
    try { const u = (await get('/auth/me')).user as User | null; setUser(u); return u } catch { return null } finally { setReady(true) }
  }, [])
  const refreshConfig = useCallback(() => get('/config').then(setConfig).catch(() => {}), [])
  useEffect(() => {
    void refresh()
    void refreshConfig()
    const on = () => { setOffline(false); void refresh(); void refreshConfig() }, off = () => setOffline(true)
    window.addEventListener('online', on); window.addEventListener('offline', off)
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off) }
  }, [refresh])
  useEffect(() => { connectLive(!!user && config?.live === 'stream'); setFastPoll(config?.live === 'poll'); return () => connectLive(false) }, [user?.id, config?.live])
  useEffect(() => { if (!msg) return; const t = setTimeout(() => setMsg(''), 4000); return () => clearTimeout(t) }, [msg])
  const list = favs ?? []
  return <Ctx.Provider value={{
    user, ready, offline, refresh, config, refreshConfig, place, setPlace, cart, setCart, cartCount: cart?.lines.reduce((n, l) => n + l.qty, 0) ?? 0,
    favs: list, toggleFav: id => setFavs(list.includes(id) ? list.filter(x => x !== id) : [...list, id]), toast: setMsg,
  }}>
    {children}
    <div aria-live="polite">{msg && <div className="toast">{msg}</div>}</div>
  </Ctx.Provider>
}
