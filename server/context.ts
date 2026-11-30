// Shared services. Everything that changes data goes through run(): one transaction, then side effects after commit.
import type { Db, Q } from './db.ts'
import type { PaymentProvider } from './payments/provider.ts'
import { DEFAULT_SETTINGS, type Settings } from '../shared/domain.ts'
import { SERVERLESS } from './config.ts'
import { sendPush } from './notify.ts'

export interface Services { db: Db; pay: PaymentProvider }
let services: Services
export const setServices = (s: Services) => { services = s }
export const db = () => services.db
export const pay = () => services.pay

export type Effect =
  | { kind: 'notify'; userId: string; title: string; body: string; url: string; orderId?: string }
  | { kind: 'event'; userIds: string[]; topic: string; id?: string }
export type Fx = Effect[]

/** Browsers listening on /api/stream, keyed by user. Single server process; see docs/ARCHITECTURE.md to scale out. */
const listeners = new Map<string, Set<(topic: string, id?: string) => void>>()
export function listen(userId: string, fn: (topic: string, id?: string) => void) {
  let s = listeners.get(userId)
  if (!s) listeners.set(userId, (s = new Set()))
  s.add(fn)
  const set = s
  // May be called twice, and late: it must never remove a newer connection's set.
  return () => { set.delete(fn); if (!set.size && listeners.get(userId) === set) listeners.delete(userId) }
}
export function emit(userIds: string[], topic: string, id?: string) {
  for (const u of new Set(userIds)) listeners.get(u)?.forEach(fn => fn(topic, id))
}

export async function run<T>(fn: (q: Q, fx: Fx) => Promise<T>): Promise<T> {
  const fx: Fx = []
  const out = await db().tx(async q => {
    const r = await fn(q, fx)
    for (const e of fx) if (e.kind === 'notify')
      await q.query('insert into notifications(user_id,order_id,title,body,url) values ($1,$2,$3,$4,$5)', [e.userId, e.orderId ?? null, e.title, e.body, e.url])
    return r
  })
  const pushes: Promise<void>[] = []
  for (const e of fx) {
    if (e.kind === 'event') emit(e.userIds, e.topic, e.id)
    else { emit([e.userId], 'notification'); pushes.push(sendPush(e.userId, e.title, e.body, e.url)) }
  }
  // A serverless instance may be frozen once it replies, so finish the pushes first there.
  if (SERVERLESS) await Promise.allSettled(pushes)
  return out
}

export async function getSettings(q: Q): Promise<Settings> {
  const { rows } = await q.query('select key, value from settings')
  return { ...DEFAULT_SETTINGS, ...Object.fromEntries(rows.map(r => [r.key, r.value])) }
}
export async function audit(q: Q, actorId: string | null, action: string, target: string, detail: object = {}) {
  await q.query('insert into audit_logs(actor_id,action,target,detail) values ($1,$2,$3,$4)', [actorId, action, target, JSON.stringify(detail)])
}
export async function adminIds(q: Q, roles = ['admin_super', 'admin_ops']) {
  return (await q.query(`select distinct user_id from user_roles r join users u on u.id=r.user_id where role = any($1::text[]) and u.status='active'`, [roles])).rows.map(r => r.user_id as string)
}
export async function memberIds(q: Q, vendorId: string) {
  return (await q.query('select user_id from vendor_members where vendor_id=$1', [vendorId])).rows.map(r => r.user_id as string)
}
