// Admin > Pictures: site pictures, restaurant covers and dish photos.
import { Hono } from 'hono'
import { audit, db, run } from '../context.ts'
import { bad, notFound } from '../util.ts'
import { isOurImage, removeImage, saveImage } from '../storage.ts'
import { admin as need, body, id, limit, str, z, type Env } from './http.ts'

export const adminPhotos = new Hono<Env>()
const OPS = 'admin_ops'
const image = z.string().max(400).refine(isOurImage, 'Upload the picture here first.')

/** Deletes an uploaded file once nothing uses it. A failed delete only leaves an unused file behind. */
async function cleanUp(url: string | null | undefined) {
  if (!url) return
  const used = (await db().query(`select 1 from site_photos where url=$1 union all select 1 from vendors where cover_url=$1
    union all select 1 from menu_items where image_url=$1 and not archived limit 1`, [url])).rows[0]
  if (!used) await removeImage(url).catch(err => console.error('[storage]', err.message))
}

adminPhotos.post('/images', async c => {
  const m = need(c, OPS)
  await limit(c, 'upload', 100, 3600, m.id)
  return c.json({ url: await saveImage(new Uint8Array(await c.req.arrayBuffer())) })
})
const Photo = z.object({ name: str(40, 2), keywords: z.array(str(40, 2)).max(20), url: image, sort: z.number().int().min(0).max(1000) })
const words = (k: string[]) => [...new Set(k.map(x => x.toLowerCase()))]

adminPhotos.post('/photos', async c => {
  const m = need(c, OPS), b = await body(c, Photo)
  const pid = await run(async q => {
    const n = (await q.query(`select count(*)::int as n from site_photos`)).rows[0].n
    if (n >= 60) throw bad('You can keep up to 60 site pictures. Remove one first.')
    const r = (await q.query(`insert into site_photos(kind,name,keywords,url,sort) values ('dish',$1,$2,$3,$4) returning id`, [b.name, words(b.keywords), b.url, b.sort])).rows[0]
    await audit(q, m.id, 'photo.added', r.id, { name: b.name })
    return r.id
  })
  return c.json({ id: pid })
})
adminPhotos.put('/photos/:id', async c => {
  const m = need(c, OPS), pid = id(c), b = await body(c, Photo)
  const old = await run(async q => {
    const p = (await q.query('select * from site_photos where id=$1 for update', [pid])).rows[0]
    if (!p) throw notFound()
    await q.query('update site_photos set name=$2, keywords=$3, url=$4, sort=$5, updated_at=now() where id=$1', [pid, b.name, p.kind === 'hero' ? [] : words(b.keywords), b.url, b.sort])
    await audit(q, m.id, 'photo.updated', pid, { name: b.name, pictureChanged: p.url !== b.url })
    return p.url as string
  })
  if (old !== b.url) await cleanUp(old)
  return c.json({ ok: true })
})
adminPhotos.delete('/photos/:id', async c => {
  const m = need(c, OPS), pid = id(c)
  const p = await run(async q => {
    const r = (await q.query('delete from site_photos where id=$1 returning *', [pid])).rows[0]
    if (!r) throw notFound()
    await audit(q, m.id, 'photo.removed', pid, { name: r.name })
    return r
  })
  await cleanUp(p.url)
  return c.json({ ok: true })
})
/** Sets, or with null removes, the home page picture. */
adminPhotos.put('/hero', async c => {
  const m = need(c, OPS), { url } = await body(c, z.object({ url: image.nullable() }))
  const old = await run(async q => {
    const p = (await q.query(`delete from site_photos where kind='hero' returning url`)).rows[0]
    if (url) await q.query(`insert into site_photos(kind,name,url) values ('hero','Home page',$1)`, [url])
    await audit(q, m.id, url ? 'photo.hero_changed' : 'photo.hero_removed', 'home')
    return p?.url as string | undefined
  })
  if (old !== url) await cleanUp(old)
  return c.json({ ok: true })
})

// ---- Restaurant pictures ----
adminPhotos.get('/vendors/:id/photos', async c => {
  need(c)
  const vid = id(c)
  const v = (await db().query('select id,name,cover_url from vendors where id=$1', [vid])).rows[0]
  if (!v) throw notFound()
  return c.json({ ...v, items: (await db().query('select id,name,image_url from menu_items where vendor_id=$1 and not archived order by created_at', [vid])).rows })
})
async function setOne(table: 'vendors' | 'menu_items', col: 'cover_url' | 'image_url', rowId: string, url: string | null, actor: string) {
  const old = await run(async q => {
    const r = (await q.query(`select ${col} as url from ${table} where id=$1 for update`, [rowId])).rows[0]
    if (!r) throw notFound()
    await q.query(`update ${table} set ${col}=$2 where id=$1`, [rowId, url])
    await audit(q, actor, url ? 'photo.changed' : 'photo.removed', rowId, { on: table === 'vendors' ? 'restaurant cover' : 'dish' })
    return r.url as string | null
  })
  if (old !== url) await cleanUp(old)
}
const One = z.object({ url: image.nullable() })
adminPhotos.put('/vendors/:id/cover', async c => { const m = need(c, OPS); await setOne('vendors', 'cover_url', id(c), (await body(c, One)).url, m.id); return c.json({ ok: true }) })
adminPhotos.put('/items/:id/photo', async c => { const m = need(c, OPS); await setOne('menu_items', 'image_url', id(c), (await body(c, One)).url, m.id); return c.json({ ok: true }) })
