import { useCallback, useEffect, useRef, useState } from 'react'

export class ApiError extends Error {
  status: number; code: string
  constructor(status: number, message: string, code: string) { super(message); this.status = status; this.code = code }
}
export async function api<T = any>(method: string, path: string, body?: unknown): Promise<T> {
  let r: Response
  try {
    r = await fetch('/api' + path, {
      method, credentials: 'same-origin',
      headers: body instanceof Blob ? { 'content-type': body.type } : body === undefined ? {} : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : body instanceof Blob ? body : JSON.stringify(body),
    })
  } catch { throw new ApiError(0, 'You appear to be offline. Check your connection and try again.', 'offline') }
  const j = await r.json().catch(() => null)
  if (!r.ok) throw new ApiError(r.status, j?.error ?? 'Something went wrong. Please try again.', j?.code ?? 'error')
  return j as T
}
export const get = <T = any>(p: string) => api<T>('GET', p)
export const post = <T = any>(p: string, b: unknown = {}) => api<T>('POST', p, b)
export const put = <T = any>(p: string, b: unknown) => api<T>('PUT', p, b)
export const patch = <T = any>(p: string, b: unknown) => api<T>('PATCH', p, b)
export const del = <T = any>(p: string) => api<T>('DELETE', p)

// ---- One shared live connection ----
let fast = false
/** Without a live stream (Vercel), pages that follow live topics check every 8 seconds while visible. */
export const setFastPoll = (v: boolean) => { fast = v }
type Fn = (topic: string, id: string) => void
const subs = new Set<Fn>()
let es: EventSource | null = null
export function connectLive(on: boolean) {
  es?.close(); es = null
  if (!on) return
  es = new EventSource('/api/stream')
  let dropped = false
  es.onerror = () => { dropped = true }
  es.addEventListener('hello', () => { if (dropped) subs.forEach(f => f('reconnect', '')); dropped = false })
  for (const t of ['order', 'offer', 'location', 'notification', 'refund', 'support'])
    es.addEventListener(t, e => subs.forEach(f => f(t, (e as MessageEvent).data)))
}
export function useTopic(fn: Fn) {
  const ref = useRef(fn); ref.current = fn
  useEffect(() => { const f: Fn = (t, i) => ref.current(t, i); subs.add(f); return () => { subs.delete(f) } }, [])
}
/** Fetch, refetch on live events, when the tab wakes, and every `poll` seconds as a fallback. */
export function useLive<T = any>(path: string | null, topics: string[] = [], poll = 30) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<ApiError | null>(null)
  const seq = useRef(0)
  const reload = useCallback(async () => {
    if (!path) return
    const n = ++seq.current
    try { const d = await get<T>(path); if (n === seq.current) { setData(d); setError(null) } } catch (e) { if (n === seq.current) setError(e as ApiError) }
  }, [path])
  useEffect(() => { setData(null); setError(null); void reload() }, [reload])
  useEffect(() => {
    const wake = () => { if (document.visibilityState === 'visible') void reload() }
    const every = topics.length && poll ? () => (fast ? Math.min(8, poll) : poll) * 1000 : () => poll * 1000
    let t = 0
    const next = () => { if (poll) t = window.setTimeout(() => { wake(); next() }, every()) }
    next()
    document.addEventListener('visibilitychange', wake); window.addEventListener('online', wake)
    return () => { clearTimeout(t); document.removeEventListener('visibilitychange', wake); window.removeEventListener('online', wake) }
  }, [reload, poll])
  useTopic(t => { if (topics.includes(t) || (t === 'reconnect' && topics.length)) void reload() })
  return { data, error, reload }
}
