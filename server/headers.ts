import { cfg, IS_PROD } from './config.ts'

/** Used by the Node server for every response, and by the Vercel build for static files. */
export function securityHeaders(): Record<string, string> {
  const tiles = 'https://' + new URL(cfg.tileUrl.replace(/[{}]/g, '')).host
  return {
    'content-security-policy': [
      `default-src 'self'`, `script-src 'self'`, `style-src 'self' 'unsafe-inline'`, `font-src 'self'`,
      `img-src 'self' data: blob: ${tiles} ${cfg.supabaseUrl}`.trim(), `connect-src 'self'`,
      `frame-ancestors 'none'`, `base-uri 'self'`, `form-action 'self'`, `object-src 'none'`,
    ].join('; '),
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'strict-origin-when-cross-origin',
    'permissions-policy': 'geolocation=(self), camera=(), microphone=()',
    ...(IS_PROD ? { 'strict-transport-security': 'max-age=31536000; includeSubDomains' } : {}),
  }
}
