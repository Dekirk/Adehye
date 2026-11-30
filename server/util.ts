import { createHash, createHmac, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto'

export class AppError extends Error {
  status: number; code: string
  constructor(status: number, message: string, code = 'error') { super(message); this.status = status; this.code = code }
}
export const bad = (m: string, code = 'invalid') => new AppError(400, m, code)
export const forbidden = (m = 'You do not have access to this.') => new AppError(403, m, 'forbidden')
export const notFound = (m = 'Not found.') => new AppError(404, m, 'not_found')
export const conflict = (m: string, code = 'conflict') => new AppError(409, m, code)

export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex')
export const token = (n = 32) => randomBytes(n).toString('base64url')
export const digits = (n: number) => String(randomInt(10 ** n)).padStart(n, '0')
const ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
export const humanCode = (n = 6) => Array.from({ length: n }, () => ALPHA[randomInt(ALPHA.length)]).join('')
export function safeEqual(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}

const opts = { N: 32768, r: 8, p: 1, maxmem: 128 * 1024 * 1024 }
const kdf = (pw: string, salt: Buffer) =>
  new Promise<Buffer>((res, rej) => scrypt(pw.normalize('NFKC'), salt, 32, opts, (e, k) => (e ? rej(e) : res(k))))
export async function hashPassword(pw: string) {
  const s = randomBytes(16)
  return `s1$${s.toString('base64')}$${(await kdf(pw, s)).toString('base64')}`
}
export async function checkPassword(pw: string, h: string) {
  const [, s, k] = h.split('$')
  return timingSafeEqual(Buffer.from(k, 'base64'), await kdf(pw, Buffer.from(s, 'base64')))
}

// RFC 6238 TOTP (SHA-1, 6 digits, 30 s) for administrator MFA.
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
export function base32(buf: Buffer) {
  let bits = '', out = ''
  for (const b of buf) bits += b.toString(2).padStart(8, '0')
  for (let i = 0; i + 5 <= bits.length; i += 5) out += B32[parseInt(bits.slice(i, i + 5), 2)]
  return out
}
function unbase32(s: string) {
  let bits = ''
  for (const c of s) bits += B32.indexOf(c).toString(2).padStart(5, '0')
  return Buffer.from((bits.match(/.{8}/g) ?? []).map(b => parseInt(b, 2)))
}
export const newTotpSecret = () => base32(randomBytes(20))
export function totpAt(secret: string, step: number) {
  const c = Buffer.alloc(8)
  c.writeBigUInt64BE(BigInt(step))
  const h = createHmac('sha1', unbase32(secret)).update(c).digest(), o = h[19] & 15
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, '0')
}
/** Returns the matched time step (stored, so a code cannot be replayed) or null. */
export function checkTotp(secret: string, code: string, lastStep: number) {
  const now = Math.floor(Date.now() / 30000)
  for (const s of [now - 1, now, now + 1]) if (s > lastStep && safeEqual(totpAt(secret, s), code)) return s
  return null
}
