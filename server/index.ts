import { serve } from '@hono/node-server'
import { APP_ENV, cfg } from './config.ts'
import { boot } from './boot.ts'
import { createApp } from './app.ts'
import { startJobs } from './jobs.ts'

const db = await boot()
const stopJobs = startJobs()
const server = serve({ fetch: createApp().fetch, port: cfg.port }, i =>
  console.log(`Ready on http://localhost:${i.port}  (${APP_ENV}; database: ${cfg.databaseUrl ? 'Postgres' : 'local files in ' + cfg.dataDir}; payments: ${cfg.paystackSecret ? 'Paystack' : 'test page'})`))
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, async () => {
  stopJobs(); server.close(); await db.close().catch(() => {}); process.exit(0)
})
