import { useEffect, useRef } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { useApp } from '../lib/state.tsx'
import { iconHtml } from './art.tsx'

export interface Pin { lat: number; lng: number; icon: string; tone?: 'black' | 'white' | ''; label: string }
interface Props { center: { lat: number; lng: number }; pins?: Pin[]; circle?: { lat: number; lng: number; radius: number }; onPick?(p: { lat: number; lng: number }): void; tall?: boolean; zoom?: number }

export default function Map({ center, pins = [], circle, onPick, tall, zoom = 14 }: Props) {
  const el = useRef<HTMLDivElement>(null), map = useRef<L.Map>(null), layer = useRef<L.LayerGroup>(null), pick = useRef(onPick), fit = useRef(() => {})
  const { config } = useApp()
  pick.current = onPick
  useEffect(() => {
    if (!config) return
    const m = L.map(el.current!, { zoomControl: true, scrollWheelZoom: !!onPick }).setView([center.lat, center.lng], zoom)
    L.tileLayer(config.tileUrl, { maxZoom: 19, attribution: '© OpenStreetMap contributors' }).addTo(m)
    layer.current = L.layerGroup().addTo(m); map.current = m
    if (onPick) m.on('click', e => pick.current?.({ lat: e.latlng.lat, lng: e.latlng.lng }))
    // Inside a dialog the map has no size at first, so fit again once it does.
    let sized = false
    const ro = new ResizeObserver(() => { m.invalidateSize(); if (!sized && el.current?.clientWidth) { sized = true; fit.current() } }); ro.observe(el.current!)
    return () => { ro.disconnect(); m.remove(); map.current = null }
  }, [config?.tileUrl])
  const key = JSON.stringify([pins, circle])
  useEffect(() => {
    const m = map.current, g = layer.current
    if (!m || !g) return
    g.clearLayers()
    const pts: L.LatLngTuple[] = []
    for (const p of pins) {
      const mk = L.marker([p.lat, p.lng], { draggable: !!onPick, alt: p.label, title: p.label, icon: L.divIcon({ className: '', iconSize: [38, 38], iconAnchor: [19, 19], html: `<div class="pin ${p.tone ?? ''}">${iconHtml(p.icon)}</div>` }) }).addTo(g)
      mk.on('dragend', () => { const q = mk.getLatLng(); pick.current?.({ lat: q.lat, lng: q.lng }) })
      pts.push([p.lat, p.lng])
    }
    let c: L.Circle | null = null
    if (circle) c = L.circle([circle.lat, circle.lng], { radius: circle.radius, color: '#14110a', weight: 2, fillColor: '#e5b12b', fillOpacity: .25 }).addTo(g)
    fit.current = () => {
      if (!el.current?.clientWidth) return
      if (c) m.fitBounds(c.getBounds(), { animate: false })
      else if (pts.length > 1) m.fitBounds(L.latLngBounds(pts), { padding: [40, 40], maxZoom: 16 })
      else if (pts.length === 1) m.setView(pts[0], m.getZoom())
    }
    fit.current()
  }, [key, config?.tileUrl])
  return <div ref={el} className={tall ? 'map tall' : 'map'} role="application" aria-label={onPick ? 'Map. Tap or drag the pin to set the exact spot.' : 'Map'} />
}
