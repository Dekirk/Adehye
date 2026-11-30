// Original drawings. The rings echo adinkrahene, the concentric Adinkra symbol of greatness; seen from above they are also a plate.
import { useId } from 'react'
import { useApp, type SitePhoto } from '../lib/state.tsx'

export function Mark({ size = 32, className }: { size?: number; className?: string }) {
  return <svg className={className} width={size} height={size} viewBox="0 0 100 100" fill="none" aria-hidden="true">
    <circle cx="50" cy="50" r="48" fill="#14110a" /><circle cx="50" cy="50" r="36" stroke="#fff" strokeWidth="5" /><circle cx="50" cy="50" r="24" stroke="#e5b12b" strokeWidth="6" /><circle cx="50" cy="50" r="10" fill="#e5b12b" />
  </svg>
}
/** The plate is the brand mark; the food on it is a photo managed in Admin > Pictures. */
export function photoFor(text: string, photos: SitePhoto[] | undefined) {
  const words = ' ' + text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ') + ' '
  return photos?.find(p => p.kind === 'dish' && p.keywords.some(k => words.includes(' ' + k.replace(/[^\p{L}\p{N}]+/gu, ' ').trim() + ' ')))?.url ?? null
}
const EmptyPlate = () => <><circle cx="50" cy="50" r="31" fill="#e5b12b" stroke="#14110a" strokeWidth="2" /><circle cx="50" cy="50" r="20" stroke="#14110a" strokeWidth="3" /><circle cx="50" cy="50" r="8" fill="#14110a" /></>

export function Rings({ className }: { className?: string }) {
  const id = useId(), { config } = useApp(), src = config?.photos.find(p => p.kind === 'hero')?.url
  return <svg className={className} viewBox="0 0 600 600" fill="none" aria-hidden="true">
    <defs><clipPath id={id}><circle cx="300" cy="300" r="218" /></clipPath></defs>
    <circle cx="300" cy="300" r="296" fill="#14110a" /><circle cx="300" cy="300" r="268" fill="#fff" />
    <circle cx="300" cy="300" r="245" stroke="#e5b12b" strokeWidth="7" strokeDasharray="2 22" strokeLinecap="round" />
    {src ? <image href={src} x="82" y="82" width="436" height="436" preserveAspectRatio="xMidYMid slice" clipPath={`url(#${id})`} /> : config && <g transform="translate(100 100) scale(4)"><EmptyPlate /></g>}
    <circle cx="300" cy="300" r="222" stroke="#14110a" strokeWidth="8" />
  </svg>
}
export function Dish({ text, className }: { text: string; className?: string }) {
  const { config } = useApp()
  return <Plate src={photoFor(text, config?.photos)} className={className} pending={!config} />
}
export function Plate({ src, className = 'art', pending }: { src: string | null; className?: string; pending?: boolean }) {
  const id = useId()
  return <svg className={className} viewBox="0 0 100 100" fill="none" aria-hidden="true">
    <circle cx="50" cy="50" r="49" fill="#14110a" /><circle cx="50" cy="50" r="45.5" fill="#fff" />
    <circle cx="50" cy="50" r="41.5" stroke="#e5b12b" strokeWidth="2" strokeDasharray=".5 4.5" strokeLinecap="round" />
    {src ? <><defs><clipPath id={id}><circle cx="50" cy="50" r="37" /></clipPath></defs><image href={src} x="13" y="13" width="74" height="74" preserveAspectRatio="xMidYMid slice" clipPath={`url(#${id})`} /></>
      : !pending && <EmptyPlate />}
  </svg>
}
const PATHS: Record<string, string> = {
  photo: 'M4 6h4l1.500-2h5L16 6h4v13H4zM12 16a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7z',
  pin: 'M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.800 12 21 12 21zM12 12a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5z', search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4', bag: 'M5 8h14l-1 12H6L5 8zM9 8V6a3 3 0 0 1 6 0v2', home: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z',
  list: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6', user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4 3.500-7 8-7s8 3 8 7', heart: 'M12 20S4 15 4 9.500A4.500 4.500 0 0 1 12 7a4.500 4.500 0 0 1 8 2.500C20 15 12 20 12 20z', clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2',
  star: 'M12 3l2.700 5.800 6.300.800-4.600 4.300 1.200 6.200L12 17l-5.600 3.100 1.200-6.200L3 9.600l6.300-.800z', bike: 'M6 19a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18 19a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 16l4-7h5l3 7M9 12h6M14 6h3', shop: 'M4 9l1-5h14l1 5M4 9h16M4 9a2.700 2.700 0 0 0 5.300 0 2.700 2.700 0 0 0 5.400 0A2.700 2.700 0 0 0 20 9M5 12v8h14v-8',
  bell: 'M6 17V11a6 6 0 0 1 12 0v6l2 1H4zM10 21h4', check: 'M5 12l5 5 9-10', alert: 'M12 4l9 16H3zM12 10v4M12 17v.5', phone: 'M6 3h3l2 5-2.500 1.500a11 11 0 0 0 6 6L16 13l5 2v3a3 3 0 0 1-3 3A15 15 0 0 1 3 6a3 3 0 0 1 3-3z', plus: 'M12 5v14M5 12h14', back: 'M15 5l-7 7 7 7', nav: 'M3 11l18-8-8 18-2-8z', close: 'M6 6l12 12M18 6L6 18', lock: 'M6 11h12v9H6zM9 11V8a3 3 0 0 1 6 0v3', target: 'M12 19a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM12 2v3M12 19v3M2 12h3M19 12h3', money: 'M3 6h18v12H3zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z', crown: 'M4 18l-1-10 5 4 4-7 4 7 5-4-1 10z', chat: 'M4 5h16v11H9l-5 4z', down: 'M6 9l6 6 6-6',
}
export function Icon({ n, size = 22, fill }: { n: string; size?: number; fill?: boolean }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill={fill ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={PATHS[n]} /></svg>
}
/** For Leaflet markers, which take an HTML string. */
export const iconHtml = (n: string) => `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${PATHS[n]}"/></svg>`
