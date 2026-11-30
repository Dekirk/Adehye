import { Hono } from 'hono'
import { deleteCookie, setCookie } from 'hono/cookie'
import { audit, db, run } from '../context.ts'
import { IS_PROD } from '../config.ts'
import { sendMail } from '../notify.ts'
import { rateLimit } from '../limits.ts'
import { AppError, bad, checkPassword, checkTotp, conflict, digits, hashPassword, newTotpSecret, safeEqual, sha256, token } from '../util.ts'
import { normalisePhone } from '../../shared/domain.ts'
import { BRAND } from '../../shared/brand.ts'
import { body, limit, me, str, z, type Ctx, type Env } from './http.ts'

export const auth = new Hono<Env>()
const DAYS = 30
const password = z.string().min(10, 'Use at least 10 characters.').max(200)
const DUMMY = await hashPassword('timing-equaliser')

async function startSession(c: Ctx, userId: string, isAdmin: boolean) {
  const t = token()
  const hours = isAdmin ? 12 : DAYS * 24
  await db().query(`insert into sessions(token_hash,user_id,expires_at) values ($1,$2, now() + $3 * interval '1 hour')`, [sha256(t), userId, hours])
  setCookie(c, 'sid', t, { httpOnly: true, sameSite: 'Lax', secure: IS_PROD, path: '/', maxAge: hours * 3600 })
}
async function sendCode(user: { id: string; email: string }, purpose: 'verify' | 'reset') {
  await rateLimit('otp:' + user.id, 5, 3600)
  const code = digits(6)
  await db().query(`update otps set used_at=now() where user_id=$1 and purpose=$2 and used_at is null`, [user.id, purpose])
  await db().query(`insert into otps(user_id,purpose,code_hash,expires_at) values ($1,$2,$3, now() + interval '15 minutes')`, [user.id, purpose, sha256(user.id + code)])
  const sent = await sendMail(user.email, purpose === 'verify' ? 'your verification code' : 'reset your password', `Your ${BRAND.name} code is ${code}. It expires in 15 minutes. If you did not ask for this, ignore it.`)
  return sent ? undefined : code // only ever returned in local mode, where no mail is sent
}
async function useCode(userId: string, purpose: string, code: string) {
  const ok = await run(async q => {
    const o = (await q.query(`select * from otps where user_id=$1 and purpose=$2 and used_at is null and expires_at > now() order by created_at desc limit 1 for update`, [userId, purpose])).rows[0]
    if (!o || o.attempts >= 5) return false
    if (!safeEqual(o.code_hash, sha256(userId + code))) { await q.query('update otps set attempts=attempts+1 where id=$1', [o.id]); return false }
    await q.query('update otps set used_at=now() where id=$1', [o.id])
    return true
  })
  if (!ok) throw bad('That code is wrong or has expired.', 'code')
}

auth.get('/me', async c => {
  const m = c.get('me')
  if (!m) return c.json({ user: null })
  const { tokenHash: _, ...user } = m
  return c.json({ user })
})
auth.post('/register', async c => {
  await limit(c, 'register', 10, 3600)
  const b = await body(c, z.object({ name: str(80, 2), email: z.email().max(200), phone: str(20), password }))
  const phone = normalisePhone(b.phone)
  if (!phone) throw bad('Enter a Ghana mobile number, for example 024 123 4567.')
  const email = b.email.toLowerCase()
  const dup = (await db().query('select 1 from users where email=$1 or phone=$2', [email, phone])).rows[0]
  if (dup) throw conflict('An account already uses that email or phone number. Sign in or reset your password.')
  const u = (await db().query('insert into users(email,phone,full_name,password_hash) values ($1,$2,$3,$4) returning id,email', [email, phone, b.name, await hashPassword(b.password)])).rows[0]
  await startSession(c, u.id, false)
  // The account exists either way; if mail is down they can ask for a new code on the next screen.
  return c.json({ ok: true, devCode: await sendCode(u, 'verify').catch(err => { console.error('[mail]', err.message); return undefined }) })
})
auth.post('/login', async c => {
  const b = await body(c, z.object({ identifier: str(200, 3), password: z.string().max(200) }))
  const ident = normalisePhone(b.identifier) ?? b.identifier.toLowerCase()
  await limit(c, 'login', 30, 600)
  await rateLimit('login:' + ident, 10, 600)
  const u = (await db().query(`select u.*, exists(select 1 from user_roles where user_id=u.id) as is_admin from users u where (email=$1 or phone=$1)`, [ident])).rows[0]
  const ok = await checkPassword(b.password, u?.password_hash ?? DUMMY)
  if (!u || !ok) throw new AppError(401, 'Those details do not match an account.', 'credentials')
  if (u.status !== 'active') throw new AppError(403, 'This account is suspended. Contact support.', 'suspended')
  await startSession(c, u.id, u.is_admin)
  return c.json({ ok: true })
})
auth.post('/logout', async c => {
  const m = c.get('me')
  if (m) {
    await db().query('delete from sessions where token_hash=$1', [m.tokenHash])
    await db().query('delete from push_subscriptions where endpoint=$1', [(await c.req.json().catch(() => ({}))).endpoint ?? ''])
  }
  deleteCookie(c, 'sid', { path: '/' })
  return c.json({ ok: true })
})
auth.post('/verify/send', async c => {
  const m = me(c)
  if (m.verified) throw conflict('Your email is already verified.')
  return c.json({ ok: true, devCode: await sendCode(m, 'verify') })
})
auth.post('/verify', async c => {
  const m = me(c)
  await limit(c, 'verify', 20, 900)
  const { code } = await body(c, z.object({ code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code.') }))
  await useCode(m.id, 'verify', code)
  await db().query('update users set email_verified_at=now() where id=$1', [m.id])
  return c.json({ ok: true })
})
auth.post('/reset/send', async c => {
  await limit(c, 'reset', 10, 3600)
  const { email } = await body(c, z.object({ email: z.email() }))
  const u = (await db().query(`select id,email from users where email=$1 and status='active'`, [email.toLowerCase()])).rows[0]
  // Same answer either way, so this cannot be used to find out who has an account.
  const devCode = u ? await sendCode(u, 'reset').catch(() => undefined) : undefined
  return c.json({ ok: true, devCode })
})
auth.post('/reset', async c => {
  await limit(c, 'reset-use', 10, 900)
  const b = await body(c, z.object({ email: z.email(), code: z.string().regex(/^\d{6}$/), password }))
  const u = (await db().query(`select id from users where email=$1`, [b.email.toLowerCase()])).rows[0]
  if (!u) throw bad('That code is wrong or has expired.', 'code')
  await useCode(u.id, 'reset', b.code)
  await db().query('update users set password_hash=$2, email_verified_at=coalesce(email_verified_at, now()) where id=$1', [u.id, await hashPassword(b.password)])
  await db().query('delete from sessions where user_id=$1', [u.id])
  return c.json({ ok: true })
})

// ---- Two-step verification (required for administrators) ----
auth.post('/mfa/setup', async c => {
  const m = me(c)
  if (!m.roles.length) throw bad('Two-step verification is for administrators.')
  if (m.mfaEnabled) throw conflict('Two-step verification is already set up.')
  const secret = newTotpSecret()
  await db().query('update users set mfa_secret=$2 where id=$1 and not mfa_enabled', [m.id, secret])
  const label = encodeURIComponent(`${BRAND.name}:${m.email}`)
  return c.json({ secret, uri: `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(BRAND.name)}` })
})
auth.post('/mfa/verify', async c => {
  const m = me(c)
  await rateLimit('mfa:' + m.id, 8, 600)
  const { code } = await body(c, z.object({ code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code.') }))
  const ok = await run(async q => {
    const u = (await q.query('select mfa_secret, mfa_last_step, mfa_enabled from users where id=$1 for update', [m.id])).rows[0]
    const step = u.mfa_secret && checkTotp(u.mfa_secret, code, u.mfa_last_step)
    if (!step) return false
    await q.query('update users set mfa_enabled=true, mfa_last_step=$2 where id=$1', [m.id, step])
    await q.query('update sessions set mfa=true where token_hash=$1', [m.tokenHash])
    if (!u.mfa_enabled) await audit(q, m.id, 'mfa.enabled', m.id)
    return true
  })
  if (!ok) throw bad('That code is not right. Check the time on your phone and try the next code.', 'code')
  return c.json({ ok: true })
})

// ---- Data protection: export and deletion ----
auth.get('/export', async c => {
  const m = me(c)
  const data = await db().asUser({ id: m.id }, async q => ({
    profile: { name: m.name, email: m.email, phone: m.phone },
    addresses: (await q.query('select label,line,landmark,digital_address,notes,lat,lng from addresses')).rows,
    orders: (await q.query('select code,status,total,created_at from orders where customer_id=$1', [m.id])).rows,
    reviews: (await q.query('select rating,comment,created_at from reviews where customer_id=$1', [m.id])).rows,
  }))
  c.header('content-disposition', 'attachment; filename="my-data.json"')
  return c.json(data)
})
auth.post('/delete', async c => {
  const m = me(c)
  const b = await body(c, z.object({ password: z.string() }))
  await rateLimit('delete:' + m.id, 5, 600)
  const u = (await db().query('select password_hash from users where id=$1', [m.id])).rows[0]
  if (!await checkPassword(b.password, u.password_hash)) throw bad('That password is not right.')
  if (m.roles.length || m.vendorIds.length || m.rider === 'approved') throw conflict('Partner and staff accounts are closed by support, so payouts can be settled first.')
  await run(async q => {
    const open = (await q.query(`select 1 from orders where customer_id=$1 and status not in ('delivered','refunded','rejected','cancelled') limit 1`, [m.id])).rows[0]
    if (open) throw conflict('You have an order in progress. Try again when it is finished.')
    // Financial records stay (they are required for accounting) but no longer identify the person.
    await q.query(`update users set email='deleted-'||id||'@invalid', phone='deleted-'||id, full_name='Deleted user', password_hash='s1$AAAA$AAAA', status='deleted', mfa_secret=null where id=$1`, [m.id])
    await q.query(`update order_delivery set recipient='Deleted', phone='', line='', landmark='', digital_address='', notes='', lat=0, lng=0 where order_id in (select id from orders where customer_id=$1)`, [m.id])
    for (const t of ['addresses', 'sessions', 'otps', 'push_subscriptions', 'notifications']) await q.query(`delete from ${t} where user_id=$1`, [m.id])
    await audit(q, m.id, 'account.deleted', m.id)
  })
  deleteCookie(c, 'sid', { path: '/' })
  return c.json({ ok: true })
})
