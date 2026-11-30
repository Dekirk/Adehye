import { join } from 'node:path'
import { assertConfig, cfg, IS_PROD, SERVERLESS } from './config.ts'
import { setServices } from './context.ts'
import { migrate, openPg, openPglite, type Db } from './db.ts'
import { initPush } from './notify.ts'
import { paystack } from './payments/paystack.ts'
import { sandbox } from './payments/sandbox.ts'

/** Opens the database, applies migrations and wires the services. Pass a Db to use your own (tests). */
export async function boot(given?: Db): Promise<Db> {
  assertConfig()
  const db = given ?? (cfg.databaseUrl ? openPg(cfg.databaseUrl) : await openPglite(join(cfg.dataDir, 'pg')))
  if (!SERVERLESS) await migrate(db) // on Vercel run `npm run migrate` from your computer instead
  const pay = cfg.paystackSecret ? paystack(cfg.paystackSecret) : IS_PROD ? null : await sandbox(db, cfg.appUrl)
  if (!pay) throw new Error('No payment provider')
  setServices({ db, pay })
  initPush()
  return db
}
