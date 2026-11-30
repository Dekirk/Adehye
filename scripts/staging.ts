// Staging: the real app with clearly labelled sample data, in its own folder (data-staging). Never touches production.
if (process.env.APP_ENV === 'production') throw new Error('Staging cannot run in production')
Object.assign(process.env, {
  APP_ENV: 'staging', DATABASE_URL: '', PAYSTACK_SECRET_KEY: '', RESEND_API_KEY: '', SUPABASE_URL: '', DATA_DIR: 'data-staging',
  PORT: '8787', APP_URL: 'http://localhost:8787',
})
const { boot } = await import('../server/boot.ts')
const { seed } = await import('./fixtures.ts')
const db = await boot()
if ((await db.query('select count(*)::int as n from users')).rows[0].n === 0) await seed(db)
await db.close()
console.log('Sample accounts (password is in scripts/fixtures.ts): customer@ vendor@ rider@ admin@ finance@staging.test')
await import('../server/index.ts')
export {}
