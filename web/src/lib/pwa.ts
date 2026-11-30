import { useEffect, useState } from 'react'
import { post } from './api.ts'

export function registerWorker() {
  if ('serviceWorker' in navigator && import.meta.env.PROD) window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => {}) })
}
// ---- Install ----
let deferred: any = null
const waiters = new Set<() => void>()
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e; waiters.forEach(f => f()) })
window.addEventListener('appinstalled', () => { deferred = null; waiters.forEach(f => f()) })
export function useInstall() {
  const [, tick] = useState(0)
  useEffect(() => { const f = () => tick(n => n + 1); waiters.add(f); return () => { waiters.delete(f) } }, [])
  const installed = matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent)
  return { installed, ios, can: !!deferred, install: async () => { await deferred?.prompt(); deferred = null; tick(n => n + 1) } }
}
// ---- Push ----
export type PushState = 'unsupported' | 'denied' | 'off' | 'on'
export async function pushState(): Promise<PushState> {
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'unsupported'
  if (Notification.permission === 'denied') return 'denied'
  const reg = await navigator.serviceWorker.getRegistration()
  if (!reg) return 'unsupported'
  return (await reg.pushManager.getSubscription()) ? 'on' : 'off'
}
export async function enablePush(vapid: string): Promise<PushState> {
  if (await Notification.requestPermission() !== 'granted') return pushState()
  const reg = await navigator.serviceWorker.ready
  const raw = atob(vapid.replace(/-/g, '+').replace(/_/g, '/'))
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: Uint8Array.from(raw, c => c.charCodeAt(0)) })
  const { endpoint, keys } = sub.toJSON()
  await post('/push', { endpoint, keys })
  return 'on'
}
export async function pushEndpoint() {
  try { return (await (await navigator.serviceWorker?.getRegistration())?.pushManager.getSubscription())?.endpoint } catch { return undefined }
}
/** Anything private the worker may hold is dropped on sign-out. */
export const clearPrivate = () => { try { navigator.serviceWorker?.controller?.postMessage('signout') } catch { /* none */ } }
