import { db } from './context.ts'
import { AppError, sha256 } from './util.ts'

const refuse = (seconds: number) => new AppError(429, `Too many attempts. Try again in ${Math.max(1, Math.ceil(seconds))} seconds.`, 'rate_limited')

/** For sensitive actions: counted in the database, so it holds across server instances. */
export async function rateLimit(key: string, max: number, seconds: number) {
  const r = (await db().query(`insert into rate_limits(key,n,reset_at) values ($1, 1, now() + $2 * interval '1 second')
    on conflict (key) do update set n = case when rate_limits.reset_at < now() then 1 else rate_limits.n + 1 end,
      reset_at = case when rate_limits.reset_at < now() then excluded.reset_at else rate_limits.reset_at end
    returning n, extract(epoch from reset_at - now())::float8 as left`, [sha256(key), seconds])).rows[0]
  if (r.n > max) throw refuse(r.left)
}
/** For general traffic: cheap and per instance. */
const buckets = new Map<string, { n: number; reset: number }>()
export function memoryLimit(key: string, max: number, seconds: number) {
  const now = Date.now()
  if (buckets.size > 20000) buckets.clear()
  let b = buckets.get(key)
  if (!b || b.reset < now) { b = { n: 0, reset: now + seconds * 1000 }; buckets.set(key, b) }
  if (++b.n > max) throw refuse((b.reset - now) / 1000)
}
export async function resetRateLimits() { buckets.clear(); await db().query('delete from rate_limits') }
