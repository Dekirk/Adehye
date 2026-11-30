// Tests use the bundled Postgres. Set TEST_DATABASE_URL to a throwaway server to run them on real Postgres instead.
import { openPg, openPglite, type Db } from '../server/db.ts'

export const REAL_PG = process.env.TEST_DATABASE_URL
export async function testDb(): Promise<Db> {
  if (!REAL_PG) return openPglite()
  const name = 't_' + crypto.randomUUID().replace(/-/g, '')
  const root = openPg(REAL_PG)
  await root.exec(`create database ${name}`)
  await root.close()
  const u = new URL(REAL_PG)
  u.pathname = '/' + name
  return openPg(u.toString())
}
