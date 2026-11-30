import { existsSync } from 'node:fs'
if (existsSync('.env') && process.env.APP_ENV !== 'test') process.loadEnvFile('.env')
const e = process.env
/** Running on Vercel: many short-lived instances instead of one long-lived server. */
export const SERVERLESS = !!e.VERCEL || e.SERVERLESS === '1'
// Anything public defaults to production, so a forgotten variable can never expose on-screen codes or the test payment page.
export const APP_ENV = (e.APP_ENV ?? (SERVERLESS ? 'production' : 'development')) as 'development' | 'staging' | 'production' | 'test'
export const IS_PROD = APP_ENV === 'production'
export const cfg = {
  port: Number(e.PORT ?? 8787),
  appUrl: (e.APP_URL ?? 'http://localhost:8787').replace(/\/$/, ''),
  databaseUrl: APP_ENV === 'test' ? '' : e.DATABASE_URL ?? '',
  dataDir: e.DATA_DIR ?? (APP_ENV === 'staging' ? 'data-staging' : 'data'),
  paystackSecret: e.PAYSTACK_SECRET_KEY ?? '',
  resendKey: e.RESEND_API_KEY ?? '', smtpUrl: e.SMTP_URL ?? '', cronSecret: e.CRON_SECRET ?? '', mailFrom: e.MAIL_FROM ?? '',
  vapidPublic: e.VAPID_PUBLIC_KEY ?? '', vapidPrivate: e.VAPID_PRIVATE_KEY ?? '', vapidSubject: e.VAPID_SUBJECT ?? 'mailto:ops@example.invalid',
  supabaseUrl: (e.SUPABASE_URL ?? '').replace(/\/$/, ''), supabaseServiceKey: e.SUPABASE_SERVICE_ROLE_KEY ?? '', bucket: e.SUPABASE_BUCKET ?? 'menu-images',
  tileUrl: e.TILE_URL ?? 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  trustProxy: e.TRUST_PROXY === '1' || SERVERLESS,
}
/** Production must be fully configured; half-configured payments or mail would fail silently later. */
export function assertConfig() {
  if (SERVERLESS && !IS_PROD && APP_ENV !== 'staging') throw new Error('On a public host APP_ENV must be production or staging')
  // A laptop running test payments against the live database could mark real refunds as paid.
  if (APP_ENV === 'development' && cfg.databaseUrl && !/localhost|127\.0\.0\.1/.test(cfg.databaseUrl)) throw new Error('Remove DATABASE_URL from your local .env. Local runs use their own database; use MIGRATE_URL for migrations.')
  if (SERVERLESS && !cfg.databaseUrl) throw new Error('Set DATABASE_URL')
  if (!IS_PROD) return
  const need = ['DATABASE_URL', 'PAYSTACK_SECRET_KEY', 'PG_CA_CERT', 'MAIL_FROM', 'VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY',
    'APP_URL', 'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY']
  const missing = need.filter(k => !e[k])
  if (!e.RESEND_API_KEY && !e.SMTP_URL) missing.push('SMTP_URL (or RESEND_API_KEY)')
  if (SERVERLESS && !e.CRON_SECRET) missing.push('CRON_SECRET')
  if (missing.length) throw new Error('Refusing to start in production. Missing: ' + missing.join(', '))
  if (!cfg.appUrl.startsWith('https://')) throw new Error('Refusing to start in production: APP_URL must be https')
}
