// Securely makes the first administrator. The person registers in the app first, then you run:
//   npm run create-admin -- their@email
// Stop the server first when using the local database (it allows one process at a time).
import '../server/config.ts'
import { boot } from '../server/boot.ts'
import { audit } from '../server/context.ts'
import { openPg } from '../server/db.ts'

const email = process.argv[2]?.toLowerCase()
if (!email) { console.error('Usage: npm run create-admin -- their@email'); process.exit(1) }
const db = process.env.MIGRATE_URL ? openPg(process.env.MIGRATE_URL) : await boot()
const u = (await db.query('select id, email_verified_at from users where email=$1', [email])).rows[0]
const any = (await db.query(`select 1 from user_roles where role='admin_super'`)).rows[0]
if (!u) console.error('No account uses that email. Register in the app first.')
else if (!u.email_verified_at) console.error('That account has not verified its email yet.')
else if (any) console.error('A super administrator already exists. Grant further roles from Admin > People so they are audited.')
else {
  await db.query(`insert into user_roles(user_id,role) values ($1,'admin_super')`, [u.id])
  await audit(db, null, 'role.bootstrap', u.id, { role: 'admin_super' })
  console.log('Done. They set up two-step verification at their next visit to Admin.')
}
await db.close()
process.exit(0)
