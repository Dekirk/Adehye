import { lazy, Suspense, useState } from 'react'
import { useLive } from '../lib/api.ts'
import { useApp, type Place } from '../lib/state.tsx'
import { Icon } from './art.tsx'
import { Note, Sheet } from './ui.tsx'
const Map = lazy(() => import('./map.tsx'))

/** City centre (Kejetia). Only where the map starts; the person sets the real point. */
export const START = { lat: 6.6966, lng: -1.6244 }

export function locate(): Promise<{ lat: number; lng: number }> {
  return new Promise((ok, no) => {
    if (!navigator.geolocation) return no(new Error('This device cannot share its location. Tap the map instead.'))
    navigator.geolocation.getCurrentPosition(p => ok({ lat: p.coords.latitude, lng: p.coords.longitude }),
      e => no(new Error(e.code === 1 ? 'Location is blocked for this site. Tap the map instead, or allow it in your browser settings.' : 'Your location could not be found. Tap the map instead.')), { enableHighAccuracy: true, timeout: 12000 })
  })
}
export function SpotPicker({ value, onChange, icon = 'pin' }: { value: { lat: number; lng: number } | null; onChange(p: { lat: number; lng: number }): void; icon?: string }) {
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  return <div className="stack tight">
    <button type="button" className="btn" disabled={busy} onClick={async () => { setBusy(true); setErr(''); try { onChange(await locate()) } catch (e: any) { setErr(e.message) } setBusy(false) }}><Icon n="target" size={20} />{busy ? 'Finding you' : 'Use my current location'}</button>
    {err && <Note>{err}</Note>}
    <Suspense fallback={<div className="map" />}><Map center={value ?? START} pins={value ? [{ ...value, icon, label: 'Chosen spot' }] : []} onPick={onChange} /></Suspense>
    <p className="small muted">{value ? 'Drag the pin to the exact spot.' : 'Tap the map to drop a pin.'}</p>
  </div>
}
/** Browsing location. Kept on this device only. */
export function PlaceSheet({ onClose }: { onClose(): void }) {
  const { place, setPlace, user } = useApp()
  const saved = useLive<any[]>(user ? '/addresses' : null, [], 0)
  const [p, setP] = useState<{ lat: number; lng: number } | null>(place)
  const choose = (x: Place) => { setPlace(x); onClose() }
  return <Sheet title="Where should we deliver?" onClose={onClose}>
    {saved.data?.map(a => <button key={a.id} className="pickrow" onClick={() => choose({ label: a.label, lat: a.lat, lng: a.lng })}><Icon n="pin" /><span className="grow"><b>{a.label}</b><br /><span className="muted small">{a.line}</span></span></button>)}
    <SpotPicker value={p} onChange={setP} />
    <button className="btn gold full" disabled={!p} onClick={() => choose({ label: 'Pinned spot', lat: p!.lat, lng: p!.lng })}>Show restaurants here</button>
  </Sheet>
}
