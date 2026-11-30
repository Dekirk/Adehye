import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { STATUS_LABEL, type OrderStatus } from '../../../shared/domain.ts'
import { ApiError } from '../lib/api.ts'
import { useApp } from '../lib/state.tsx'
import { Icon, Mark } from './art.tsx'

export function Sheet({ title, onClose, children }: { title: string; onClose(): void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); return () => d.close() }, [])
  return <dialog ref={ref} aria-label={title} onCancel={e => { e.preventDefault(); onClose() }} onClick={e => { if (e.target === ref.current) onClose() }}>
    <div><div className="row between" style={{ flexWrap: 'nowrap' }}><h2>{title}</h2><button className="iconbtn" onClick={onClose} aria-label="Close"><Icon n="close" /></button></div>{children}</div>
  </dialog>
}
export function Empty({ title, text, children }: { title: string; text?: string; children?: ReactNode }) {
  return <div className="empty"><Mark size={112} className="mark" /><h2>{title}</h2>{text && <p className="muted">{text}</p>}{children}</div>
}
export function Skeletons({ n = 3, h = 110 }: { n?: number; h?: number }) {
  return <div className="stack" aria-busy="true" aria-label="Loading">{Array.from({ length: n }, (_, i) => <div key={i} className="skel" style={{ minHeight: h }} />)}</div>
}
export function Note({ children, alert }: { children: ReactNode; alert?: boolean }) {
  return <div className={alert ? 'note alert' : 'note'} role={alert ? 'alert' : undefined}><Icon n="alert" size={19} /><div>{children}</div></div>
}
export function Failed({ error, retry }: { error: ApiError; retry(): void }) {
  return <Empty title={error.code === 'offline' ? 'No connection' : error.status === 404 ? 'Not found' : 'That did not load'} text={error.message}><button className="btn" onClick={retry}>Try again</button></Empty>
}
/** Renders loading, error and data states the same way everywhere. */
export function Load<T>({ live, children, h }: { live: { data: T | null; error: ApiError | null; reload(): void }; children(d: T): ReactNode; h?: number }) {
  if (live.data) return <>{children(live.data)}</>
  if (live.error) return <div className="card"><Failed error={live.error} retry={live.reload} /></div>
  return <Skeletons h={h} />
}
const TONE: Partial<Record<string, string>> = { paid: 'gold', accepted: 'gold', preparing: 'gold', ready: 'gold', picked_up: 'gold', approved: 'gold', requested: 'gold', open: 'gold', processing: 'gold', pending: 'gold', rejected: 'black', cancelled: 'black', payment_failed: 'black', failed: 'black', suspended: 'black', mismatch: 'black' }
export function Status({ s, children }: { s: string; children?: ReactNode }) {
  const label = children ?? STATUS_LABEL[s as OrderStatus] ?? s.replace(/_/g, ' ').replace(/^./, c => c.toUpperCase())
  return <span className={`pill ${TONE[s] ?? ''}`}>{s === 'delivered' || s === 'completed' || s === 'refunded' ? <Icon n="check" size={14} /> : null}{label}</span>
}
export function Switch({ on, onChange, children, disabled }: { on: boolean; onChange(v: boolean): void; children: ReactNode; disabled?: boolean }) {
  return <button type="button" role="switch" aria-checked={on} className="switch" disabled={disabled} onClick={() => onChange(!on)}><i />{children}</button>
}
export function Stepper({ n, set, min = 0, max = 50 }: { n: number; set(n: number): void; min?: number; max?: number }) {
  return <span className="step"><button type="button" aria-label="One less" disabled={n <= min} onClick={() => set(n - 1)}>−</button><b className="num" aria-live="polite">{n}</b><button type="button" aria-label="One more" disabled={n >= max} onClick={() => set(n + 1)}>+</button></span>
}
/** Runs an action with a busy flag and shows what went wrong in plain words. */
export function useAction() {
  const { toast } = useApp()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<ApiError | null>(null)
  const lock = useRef(false)
  async function go(fn: () => Promise<unknown>, done?: string) {
    if (lock.current) return false
    lock.current = true; setBusy(true); setError(null)
    try { await fn(); if (done) toast(done); return true } catch (e) {
      const err = e instanceof ApiError ? e : new ApiError(0, 'Something went wrong. Please try again.', 'error')
      if (!(e instanceof ApiError)) console.error(e)
      setError(err); return false
    } finally { lock.current = false; setBusy(false) }
  }
  return { busy, error, go, setError }
}
export function Form({ onSubmit, children, label, tone = 'gold' }: { onSubmit(d: Record<string, string>): Promise<unknown>; children: ReactNode; label: string; tone?: string }) {
  const { busy, error, go } = useAction()
  return <form className="stack" onSubmit={(e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const d = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>; void go(() => onSubmit(d)) }}>
    {children}{error && <Note alert>{error.message}</Note>}<button className={`btn full ${tone}`} disabled={busy}>{busy ? 'Please wait' : label}</button>
  </form>
}
/** Asks for a short reason before doing something serious. */
export function Ask({ title, label, min = 3, action, onClose, onDone, children }: { title: string; label: string; min?: number; action: string; onClose(): void; onDone(text: string): Promise<unknown>; children?: ReactNode }) {
  return <Sheet title={title} onClose={onClose}>{children}<Form label={action} tone="black" onSubmit={async d => { await onDone(d.text); onClose() }}><label className="field">{label}<textarea name="text" required minLength={min} maxLength={200} /></label></Form></Sheet>
}
export const when = (d: string | null) => d ? new Date(d).toLocaleString('en-GH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Accra' }) : ''
export const clock = (d: string | null) => d ? new Date(d).toLocaleTimeString('en-GH', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Accra' }) : ''
export function useNow(ms = 1000) { const [n, set] = useState(Date.now()); useEffect(() => { const t = setInterval(() => set(Date.now()), ms); return () => clearInterval(t) }, [ms]); return n }
