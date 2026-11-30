import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import nodemailer from 'nodemailer'
import webpush from 'web-push'
import { APP_ENV, cfg, IS_PROD, SERVERLESS } from './config.ts'
import { db } from './context.ts'
import { BRAND } from '../shared/brand.ts'

let pub = ''
/** Outside production a key pair is generated once and kept in the data folder, so push works with no setup. */
export function initPush() {
  let keys = { publicKey: cfg.vapidPublic, privateKey: cfg.vapidPrivate }
  if (!keys.publicKey && APP_ENV !== 'test' && !SERVERLESS) {
    const f = join(cfg.dataDir, 'vapid.json')
    if (existsSync(f)) keys = JSON.parse(readFileSync(f, 'utf8'))
    else { keys = webpush.generateVAPIDKeys(); mkdirSync(cfg.dataDir, { recursive: true }); writeFileSync(f, JSON.stringify(keys)) }
  }
  if (!keys.publicKey) return
  webpush.setVapidDetails(cfg.vapidSubject, keys.publicKey, keys.privateKey)
  pub = keys.publicKey
}
export const vapidPublicKey = () => pub

export async function sendPush(userId: string, title: string, body: string, url: string) {
  if (!pub) return
  try {
    const { rows } = await db().query('select endpoint, keys from push_subscriptions where user_id=$1', [userId])
    await Promise.all(rows.map(r =>
      webpush.sendNotification({ endpoint: r.endpoint, keys: r.keys }, JSON.stringify({ title, body, url }), { TTL: 3600, timeout: 3000 }).catch(async (err: any) => {
        if (err.statusCode === 404 || err.statusCode === 410) await db().query('delete from push_subscriptions where endpoint=$1', [r.endpoint])
      })))
  } catch (err: any) { console.error('[push]', err.message) }
}

/** Returns true when really emailed; false in local mode, where the caller may show the code on screen. */
export async function sendMail(to: string, subject: string, text: string): Promise<boolean> {
  if (cfg.smtpUrl) {
    await nodemailer.createTransport(cfg.smtpUrl).sendMail({ from: cfg.mailFrom, to, subject: `${BRAND.name}: ${subject}`, text })
    return true
  }
  if (!cfg.resendKey) {
    if (IS_PROD || SERVERLESS || !/localhost|127.0.0.1/.test(cfg.appUrl)) throw new Error('Mail is not configured')
    if (APP_ENV !== 'test') console.log(`[mail: local mode] ${subject}`)
    return false
  }
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST', headers: { authorization: `Bearer ${cfg.resendKey}`, 'content-type': 'application/json' },
    body: JSON.stringify({ from: cfg.mailFrom, to: [to], subject: `${BRAND.name}: ${subject}`, text }), signal: AbortSignal.timeout(10000),
  })
  if (!r.ok) throw new Error(`Mail provider returned ${r.status}`)
  return true
}
