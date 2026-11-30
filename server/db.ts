import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import pg from 'pg'
import { SERVERLESS } from './config.ts'

export interface Q { query<T = any>(sql: string, params?: any[]): Promise<{ rows: T[]; rowCount: number }> }
export interface Viewer { id: string | null; mfa?: boolean }
export interface Db extends Q {
  /** Run in one transaction as the owner. Never call db.query inside: use the q you are given. */
  tx<T>(fn: (q: Q) => Promise<T>): Promise<T>
  /** Read as the restricted role, so row-level security decides what is visible. */
  asUser<T>(v: Viewer, fn: (q: Q) => Promise<T>): Promise<T>
  exec(sql: string): Promise<void>
  dump(): Promise<Uint8Array | null>
  close(): Promise<void>
}

async function become(q: Q, v: Viewer) {
  await q.query(`select set_config('app.uid',$1,true), set_config('app.mfa',$2,true)`, [v.id ?? '', v.mfa ? 'on' : 'off'])
  await q.query('set local role app_user')
}

/** Bundled Postgres: used on a laptop and in tests, so the app runs with no accounts at all. */
export async function openPglite(dir?: string, load?: Uint8Array): Promise<Db> {
  if (dir && !existsSync(dir)) mkdirSync(dir, { recursive: true })
  const { PGlite } = await import('@electric-sql/pglite')
  const lite = await PGlite.create({ dataDir: dir, loadDataDir: load ? new Blob([load as BlobPart]) : undefined })
  const wrap = (x: any): Q => ({
    async query(sql, params) {
      const r = await x.query(sql, params)
      return { rows: r.rows, rowCount: r.affectedRows || r.rows.length }
    },
  })
  return {
    ...wrap(lite),
    tx: fn => lite.transaction(t => fn(wrap(t))) as any,
    asUser: (v, fn) => lite.transaction(async t => { const q = wrap(t); await become(q, v); return fn(q) }) as any,
    exec: async s => { await lite.exec(s) },
    dump: async () => new Uint8Array(await (await lite.dumpDataDir('gzip')).arrayBuffer()),
    close: () => lite.close(),
  }
}

/** Supabase (or any) Postgres. */
export function openPg(url: string): Db {
  const local = /localhost|127\.0\.0\.1/.test(url)
  const ca = process.env.PG_CA_CERT?.replaceAll('\\n', '\n') || undefined
  const pool = new pg.Pool({ connectionString: url, max: SERVERLESS ? 3 : 10, idleTimeoutMillis: 10000, connectionTimeoutMillis: 10000, ssl: local ? undefined : ca ? { ca } : { rejectUnauthorized: false } })
  pool.on('error', err => console.error('[db]', err.message))
  const wrap = (x: pg.Pool | pg.PoolClient): Q => ({
    async query(sql, params) {
      const r = await x.query(sql, params)
      return { rows: r.rows as any[], rowCount: r.rowCount ?? 0 }
    },
  })
  async function tx<T>(fn: (q: Q) => Promise<T>, v?: Viewer) {
    const c = await pool.connect()
    try {
      await c.query('begin')
      const q = wrap(c)
      if (v) await become(q, v)
      const r = await fn(q)
      await c.query('commit')
      return r
    } catch (err) {
      await c.query('rollback').catch(() => {})
      throw err
    } finally { c.release() }
  }
  return {
    ...wrap(pool), tx: fn => tx(fn), asUser: (v, fn) => tx(fn, v),
    exec: async s => { await pool.query(s) }, dump: async () => null, close: () => pool.end(),
  }
}

export async function migrate(db: Db) {
  await db.exec(`create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now());
    alter table schema_migrations enable row level security;`)
  const dir = join(dirname(fileURLToPath(import.meta.url)), 'migrations')
  const done = new Set((await db.query('select name from schema_migrations')).rows.map(r => r.name))
  for (const f of readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) {
    if (done.has(f)) continue
    try {
      await db.exec(`begin;\n${readFileSync(join(dir, f), 'utf8')}\n;insert into schema_migrations(name) values ('${f}'); commit;`)
    } catch (err: any) {
      await db.exec('rollback').catch(() => {})
      throw new Error(`Migration ${f} failed: ${err.message}`)
    }
  }
}
