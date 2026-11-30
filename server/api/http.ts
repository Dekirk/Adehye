import type { Context } from 'hono'
import { z } from 'zod'
import { db } from '../context.ts'
import { cfg } from '../config.ts'
import { memoryLimit, rateLimit } from '../limits.ts'
import { AppError, bad, forbidden, sha256 } from '../util.ts'
import type { Viewer } from '../db.ts'

export interface Me {
  id: string; email: string; phone: string; name: string; verified: boolean; mfa: boolean; mfaEnabled: boolean
  roles: string[]; vendorIds: string[]; rider: string | null; tokenHash: string
}
export type Env = { Variables: { me: Me | null; ip: string } }
export type Ctx = Context<Env>

export async function loadMe(sid: string | undefined): Promise<Me | null> {
  if (!sid) return null
  const h = sha256(sid)
  const r = (await db().query(`select u.id, u.email, u.phone, u.full_name, u.email_verified_at, u.mfa_enabled, s.mfa,
      (select coalesce(array_agg(role order by role),'{}') from user_roles where user_id=u.id) as roles,
      (select coalesce(array_agg(vendor_id),'{}') from vendor_members where user_id=u.id) as vendor_ids,
      (select status from riders where user_id=u.id) as rider
    from sessions s join users u on u.id=s.user_id where s.token_hash=$1 and s.expires_at > now() and u.status='active'`, [h])).rows[0]
  return r ? {
    id: r.id, email: r.email, phone: r.phone, name: r.full_name, verified: !!r.email_verified_at, mfa: r.mfa, mfaEnabled: r.mfa_enabled,
    roles: r.roles, vendorIds: r.vendor_ids, rider: r.rider, tokenHash: h,
  } : null
}
export function me(c: Ctx): Me {
  const m = c.get('me')
  if (!m) throw new AppError(401, 'Please sign in.', 'signin')
  return m
}
export function verified(c: Ctx): Me {
  const m = me(c)
  if (!m.verified) throw new AppError(403, 'Please verify your email first.', 'unverified')
  return m
}
/** Admin scope check. admin_super satisfies any scope. MFA is mandatory. */
export function admin(c: Ctx, ...scopes: string[]): Me {
  const m = me(c)
  if (!m.roles.length) throw forbidden()
  if (!m.mfa) throw new AppError(403, 'Two-step verification is required.', 'mfa')
  if (scopes.length && !m.roles.includes('admin_super') && !scopes.some(s => m.roles.includes(s))) throw forbidden()
  return m
}
export function member(c: Ctx, vendorId: string): Me {
  const m = verified(c)
  if (!m.vendorIds.includes(vendorId)) throw forbidden()
  return m
}
export function rider(c: Ctx): Me {
  const m = verified(c)
  if (m.rider !== 'approved') throw forbidden('Your rider profile is not approved yet.')
  return m
}
/** Row-level-security viewer. Admin power only counts on an MFA session. */
export const viewer = (m: Me | null): Viewer => ({ id: m?.id ?? null, mfa: !!m?.mfa })

export async function body<T extends z.ZodType>(c: Ctx, schema: T): Promise<z.infer<T>> {
  const j = await c.req.json().catch(() => { throw bad('Invalid request.') })
  const r = schema.safeParse(j)
  if (!r.success) {
    const i = r.error.issues[0]
    throw bad(`${i.path.join('.') || 'Request'}: ${i.message}`)
  }
  return r.data
}
export function id(c: Ctx, name = 'id'): string {
  const v = c.req.param(name) ?? ''
  if (!/^[0-9a-f-]{36}$/i.test(v)) throw new AppError(404, 'Not found.', 'not_found')
  return v
}
/** Await this. Counted in the database per client address (and per account when extra is given). */
export async function limit(c: Ctx, name: string, max: number, seconds: number, extra = '') {
  await rateLimit(`${name}:${extra || c.get('ip')}`, max, seconds)
}
export { memoryLimit }
export function clientIp(c: Ctx): string {
  if (cfg.trustProxy) {
    // The last entry is the one our own proxy appended; earlier ones can be forged by the client.
    const f = c.req.header('x-forwarded-for')?.split(',').at(-1)?.trim()
    if (f) return f
  }
  return (c.env as any)?.incoming?.socket?.remoteAddress ?? 'local'
}
export const str = (max: number, min = 0) => z.string().trim().min(min, min ? 'This is required.' : undefined).max(max)
export const lat = z.number().min(-90).max(90)
export const lng = z.number().min(-180).max(180)
export const uuid = z.string().regex(/^[0-9a-f-]{36}$/i)
export const money = z.number().int().min(0).max(100_000_000)
export { z }
