// Entry point on Vercel. scripts/build-vercel.ts bundles this into one function.
import { getRequestListener } from '@hono/node-server'
import { boot } from './boot.ts'
import { createApp } from './app.ts'

let ready: Promise<ReturnType<typeof getRequestListener>> | null = null
export default async function handler(req: any, res: any) {
  // A failed start (for example the database is briefly unreachable) is retried on the next request.
  ready ??= boot().then(() => getRequestListener(createApp().fetch)).catch(err => { ready = null; throw err })
  try { return (await ready)(req, res) } catch (err: any) {
    console.error('[boot]', err.message)
    res.statusCode = 503
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({ error: 'The service is starting or not configured yet. Please try again shortly.', code: 'boot' }))
  }
}
