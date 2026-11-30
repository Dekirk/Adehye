import { beforeAll, describe, expect, it } from 'vitest'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { Db } from '../server/db.ts'
import { cfg } from '../server/config.ts'
import { adminUser, Client, makeApp, world, type World } from './helpers.ts'

let app: any, db: Db, w: World
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])
beforeAll(async () => { cfg.dataDir = join(process.env.TEMP ?? '/tmp', 'adehye-photo-test'); ({ app, db } = await makeApp()); w = await world(app, db) })
const photos = async () => (await new Client(app).get('/config')).json.photos as any[]
const up = async () => (await w.admin.call('POST', '/api/admin/images', PNG)).json.url as string
const onDisk = (u: string) => existsSync(join(cfg.dataDir, 'uploads', u.split('/').pop()!))

describe('pictures', () => {
  it('starts with the supplied photos', async () => {
    const p = await photos()
    expect(p.find(x => x.kind === 'hero').url).toBe('/food/waakye.webp')
    expect(p.filter(x => x.kind === 'dish').map(x => x.name)).toEqual(['Jollof', 'Waakye', 'Fufu', 'Pizza', 'Grills'])
  })
  it('lets an administrator add, update and remove a picture, and the public site follows', async () => {
    const url = await up()
    const { id } = (await w.admin.post('/admin/photos', { name: 'Banku', keywords: ['Banku', 'akple', 'banku'], url, sort: 9 })).json
    expect((await photos()).find(x => x.id === id)).toMatchObject({ name: 'Banku', keywords: ['banku', 'akple'], url })
    const url2 = await up()
    expect((await w.admin.put('/admin/photos/' + id, { name: 'Banku', keywords: ['banku'], url: url2, sort: 9 })).status).toBe(200)
    expect(onDisk(url)).toBe(false); expect(onDisk(url2)).toBe(true)
    expect((await w.admin.del('/admin/photos/' + id)).status).toBe(200)
    expect(onDisk(url2)).toBe(false)
    expect((await photos()).some(x => x.id === id)).toBe(false)
  })
  it('changes and removes the home page picture', async () => {
    const url = await up()
    await w.admin.put('/admin/hero', { url })
    expect((await photos()).filter(x => x.kind === 'hero').map(x => x.url)).toEqual([url])
    await w.admin.put('/admin/hero', { url: null })
    expect((await photos()).some(x => x.kind === 'hero')).toBe(false)
  })
  it('changes restaurant covers and dish photos, and keeps a file that is still used elsewhere', async () => {
    const url = await up()
    expect((await w.admin.put(`/admin/vendors/${w.vid}/cover`, { url })).status).toBe(200)
    expect((await w.admin.put(`/admin/items/${w.jollof}/photo`, { url })).status).toBe(200)
    expect((await new Client(app).get('/catalogue')).json.vendors[0].cover_url).toBe(url)
    await w.admin.put(`/admin/vendors/${w.vid}/cover`, { url: null })
    expect(onDisk(url)).toBe(true)
    await w.admin.put(`/admin/items/${w.jollof}/photo`, { url: null })
    expect(onDisk(url)).toBe(false)
  })
  it('refuses outside addresses, path tricks and files that are not images', async () => {
    for (const url of ['https://evil.example/x.png', '/uploads/../../.env', 'javascript:alert(1)', '/uploads/x.svg'])
      expect((await w.admin.put('/admin/hero', { url })).status, url).toBe(400)
    expect((await w.admin.call('POST', '/api/admin/images', new TextEncoder().encode('<svg onload=alert(1)>'))).status).toBe(400)
  })
  it('is closed to customers, vendors and finance staff, and audited', async () => {
    const fin = await adminUser(app, db, 'admin_finance')
    for (const c of [w.cust, w.owner, fin, new Client(app)]) {
      expect([401, 403]).toContain((await c.put('/admin/hero', { url: null })).status)
      expect([401, 403]).toContain((await c.call('POST', '/api/admin/images', PNG)).status)
      expect([401, 403]).toContain((await c.put(`/admin/vendors/${w.vid}/cover`, { url: null })).status)
    }
    expect((await w.admin.get('/admin/audit')).json.some((a: any) => a.action === 'photo.hero_removed')).toBe(true)
  })
})
