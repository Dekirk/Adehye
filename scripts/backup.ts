// Local database backup to backups/. On Supabase use its backups plus pg_dump (docs/OPERATIONS.md).
import { mkdirSync, writeFileSync } from 'node:fs'
import { boot } from '../server/boot.ts'
const db = await boot(), d = await db.dump()
if (!d) console.log('This project uses a hosted Postgres. Follow the Supabase backup steps in docs/OPERATIONS.md.')
else {
  mkdirSync('backups', { recursive: true })
  const f = `backups/${new Date().toISOString().replace(/[:.]/g, '-')}.tar.gz`
  writeFileSync(f, d)
  console.log('Saved', f)
}
await db.close()
process.exit(0)
