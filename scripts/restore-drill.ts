// Proves a backup restores: loads it into an isolated in-memory database and checks the books.
//   npm run restore-drill -- backups/FILE
import { readFileSync } from 'node:fs'
import { migrate, openPglite } from '../server/db.ts'
const db = await openPglite(undefined, readFileSync(process.argv[2]))
await migrate(db)
const r = (await db.query(`select (select count(*) from users)::int as users, (select count(*) from orders)::int as orders,
  (select count(*) from payments where status='success')::int as payments, (select coalesce(sum(amount),0) from ledger_entries)::int as ledger_sum`)).rows[0]
console.log(r, r.ledger_sum === 0 ? 'Restore OK: ledger balances.' : 'PROBLEM: ledger does not balance.')
process.exit(r.ledger_sum === 0 ? 0 : 1)
