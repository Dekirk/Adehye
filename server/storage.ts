// Menu images. Supabase Storage when configured, otherwise a local folder. Type is decided by the bytes, never the filename.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { cfg } from './config.ts'
import { AppError, bad, token } from './util.ts'

function kind(b: Uint8Array): { ext: string; mime: string } | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { ext: 'jpg', mime: 'image/jpeg' }
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { ext: 'png', mime: 'image/png' }
  const s = String.fromCharCode(...b.slice(0, 12))
  if (s.startsWith('RIFF') && s.slice(8) === 'WEBP') return { ext: 'webp', mime: 'image/webp' }
  return null
}
export async function saveImage(bytes: Uint8Array): Promise<string> {
  if (bytes.length > 2_000_000) throw bad('Images must be under 2 MB.')
  const k = kind(bytes)
  if (!k) throw bad('Use a JPEG, PNG or WebP image.')
  const name = `${token(16)}.${k.ext}`
  if (cfg.supabaseUrl && cfg.supabaseServiceKey) {
    const r = await fetch(`${cfg.supabaseUrl}/storage/v1/object/${cfg.bucket}/${name}`, {
      method: 'POST', body: bytes as BodyInit, signal: AbortSignal.timeout(15000),
      headers: { authorization: `Bearer ${cfg.supabaseServiceKey}`, apikey: cfg.supabaseServiceKey, 'content-type': k.mime, 'cache-control': 'max-age=31536000' },
    })
    if (!r.ok) throw new AppError(502, 'The image could not be saved. Please try again.', 'storage')
    return `${cfg.supabaseUrl}/storage/v1/object/public/${cfg.bucket}/${name}`
  }
  const dir = join(cfg.dataDir, 'uploads')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, name), bytes)
  return '/uploads/' + name
}

const NAME = '[A-Za-z0-9_-]{16,64}\\.(?:jpg|png|webp)'
const remotePrefix = () => cfg.supabaseUrl && `${cfg.supabaseUrl}/storage/v1/object/public/${cfg.bucket}/`
/** Only pictures uploaded here, or shipped with the app, can be shown. */
export function isOurImage(url: string) {
  const r = remotePrefix()
  return /^\/food\/[a-z0-9-]+\.webp$/.test(url) || new RegExp('^/uploads/' + NAME + '$').test(url) || (!!r && url.startsWith(r) && new RegExp('^' + NAME + '$').test(url.slice(r.length)))
}
export async function removeImage(url: string) {
  const r = remotePrefix()
  if (!isOurImage(url) || url.startsWith('/food/')) return
  if (url.startsWith('/uploads/')) return rmSync(join(cfg.dataDir, 'uploads', url.slice('/uploads/'.length)), { force: true })
  const res = await fetch(`${cfg.supabaseUrl}/storage/v1/object/${cfg.bucket}/${url.slice((r as string).length)}`, {
    method: 'DELETE', headers: { authorization: `Bearer ${cfg.supabaseServiceKey}`, apikey: cfg.supabaseServiceKey }, signal: AbortSignal.timeout(10000),
  })
  if (!res.ok) throw new Error('delete returned ' + res.status)
}
