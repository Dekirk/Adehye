// Applies new files in server/migrations to the database in MIGRATE_URL. Safe to run again: finished files are skipped.
import { cfg } from '../server/config.ts'
import { migrate, openPg } from '../server/db.ts'
const url = process.env.MIGRATE_URL || cfg.databaseUrl
if (!url) { console.error('Set MIGRATE_URL in .env first (see docs/02-SUPABASE.md).'); process.exit(1) }
const db = openPg(url)
try {
  await migrate(db)
  const r = (await db.query('select name from schema_migrations order by name')).rows.map(r => r.name)
  const open = (await db.query(`select relname from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and relkind='r' and not relrowsecurity`)).rows
  await db.asUser({ id: null }, q => q.query('select 1 from zones limit 1'))
  console.log('Migrations applied:', r.join(', '))
  console.log(open.length ? 'WARNING: row-level security is off on ' + open.map(o => o.relname).join(', ') : 'Row-level security is on for every table, and the restricted role works.')
} catch (err: any) { console.error(err.message); process.exitCode = 1 }
await db.close()
