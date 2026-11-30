import { useId, useState } from 'react'
import { del, post, put, useLive } from '../lib/api.ts'
import { useApp, type SitePhoto } from '../lib/state.tsx'
import { uploadTo } from '../lib/upload.ts'
import { Dish, Icon, Rings } from '../components/art.tsx'
import { Empty, Form, Load, Note, Sheet, useAction } from '../components/ui.tsx'
import { ApiError } from '../lib/api.ts'

/** A labelled file picker that uploads at once and hands back the new address. */
function Picker({ label, max, onUrl, busyWith }: { label: string; max?: number; onUrl(url: string): Promise<unknown> | void; busyWith?: ReturnType<typeof useAction> }) {
  const own = useAction(), { busy, go } = busyWith ?? own, fid = useId()
  return <><input id={fid} className="vh" type="file" accept="image/*" disabled={busy} onChange={e => {
    const el = e.currentTarget, f = el.files?.[0]
    if (f) void go(async () => onUrl(await uploadTo('/admin/images', f, max))).then(() => { el.value = '' })
  }} /><label htmlFor={fid} className="btn sm" aria-disabled={busy}>{busy ? 'Uploading' : label}</label>{!busyWith && own.error && <Note alert>{own.error.message}</Note>}</>
}
const thumb = { width: 72, height: 72, borderRadius: 14, objectFit: 'cover' as const, flex: 'none', background: 'var(--gold-pale)' }

export function AdminPhotos() {
  const { config, refreshConfig, toast, user } = useApp()
  const [edit, setEdit] = useState<Partial<SitePhoto> | null>(null), [confirm, setConfirm] = useState<SitePhoto | null>(null)
  const act = useAction()
  const photos = config?.photos ?? [], hero = photos.find(p => p.kind === 'hero'), dishes = photos.filter(p => p.kind === 'dish')
  const may = user!.roles.some(r => r !== 'admin_finance')
  const done = async (m: string) => { await refreshConfig(); toast(m) }
  return <div className="stack"><h1>Pictures</h1>{!may && <Note>Only operations and super administrators can change pictures.</Note>}{act.error && <Note alert>{act.error.message}</Note>}
    <section className="card row between"><div className="row"><span style={{ width: 120 }}><Rings /></span><div><h2>Home page picture</h2><p className="small muted">The large plate. Use a photo at least 900 pixels wide.</p></div></div>
      {may && <div className="row"><Picker label={hero ? 'Replace' : 'Add picture'} max={1400} busyWith={act} onUrl={async url => { await put('/admin/hero', { url }); await done('Home page picture updated') }} />{hero && <button className="btn sm" disabled={act.busy} onClick={() => act.go(async () => { await put('/admin/hero', { url: null }); await done('Home page picture removed') })}>Remove</button>}</div>}</section>
    <section className="card"><div className="row between"><div><h2>Dish pictures</h2><p className="small muted">Shown on the home page, and for dishes with no photo of their own.</p></div>{may && <button className="btn gold" onClick={() => setEdit({})}><Icon n="plus" size={19} />Add picture</button>}</div>
      {dishes.length ? <div className="list">{dishes.map(p => <div key={p.id} className="row between"><div className="row grow" style={{ flexWrap: 'nowrap' }}><img src={p.url} alt="" style={thumb} /><div className="grow"><b>{p.name}</b><p className="small muted">{p.keywords.length ? 'Used for: ' + p.keywords.join(', ') : 'Home page only'}</p></div></div>{may && <div className="row"><button className="btn sm" onClick={() => setEdit(p)}>Edit</button><button className="btn sm" onClick={() => setConfirm(p)}>Remove</button></div>}</div>)}</div> : <Empty title="No dish pictures" text="Dishes show a plain plate until you add one." />}</section>
    <VendorPhotos may={may} />
    {edit && <PhotoSheet p={edit} next={dishes.length + 1} onClose={() => setEdit(null)} onSaved={async () => { setEdit(null); await done('Picture saved') }} />}
    {confirm && <Sheet title={`Remove ${confirm.name}?`} onClose={() => setConfirm(null)}><p>Customers stop seeing this picture straight away. The uploaded file is deleted.</p>{act.error && <Note alert>{act.error.message}</Note>}<button className="btn black" disabled={act.busy} onClick={() => act.go(async () => { await del('/admin/photos/' + confirm.id); setConfirm(null); await done('Picture removed') })}>Remove picture</button></Sheet>}
  </div>
}
function PhotoSheet({ p, next, onClose, onSaved }: { p: Partial<SitePhoto>; next: number; onClose(): void; onSaved(): Promise<void> }) {
  const [url, setUrl] = useState(p.url ?? '')
  return <Sheet title={p.id ? 'Edit picture' : 'Add picture'} onClose={onClose}>
    {url && <img src={url} alt="Chosen picture" style={{ borderRadius: 16, maxHeight: 220, width: '100%', objectFit: 'cover' }} />}
    <div className="row"><Picker label={url ? 'Replace picture' : 'Choose picture'} max={1000} onUrl={setUrl} /></div>
    <Form label="Save" tone="black" onSubmit={async d => {
      if (!url) throw new ApiError(0, 'Choose a picture first.', 'image')
      const b = { name: d.name, url, sort: Number(d.sort), keywords: d.keywords.split(',').map(x => x.trim()).filter(Boolean) }
      await (p.id ? put('/admin/photos/' + p.id, b) : post('/admin/photos', b)); await onSaved()
    }}>
      <label className="field">Name<input name="name" required minLength={2} maxLength={40} defaultValue={p.name} placeholder="Banku" /><small>Tapping the picture searches for this name</small></label>
      <label className="field">Use it for dishes containing<input name="keywords" defaultValue={p.keywords?.join(', ')} placeholder="banku, akple" /><small>Separate words with commas. A dish's own photo always comes first.</small></label>
      <label className="field">Position<input name="sort" type="number" min={0} max={1000} required defaultValue={p.sort ?? next} /></label></Form></Sheet>
}
function VendorPhotos({ may }: { may: boolean }) {
  const list = useLive<any[]>('/admin/vendors', [], 0)
  const [vid, setVid] = useState('')
  const live = useLive(vid ? `/admin/vendors/${vid}/photos` : null, [], 0), act = useAction(), { toast } = useApp()
  const set = async (path: string, url: string | null) => { await put(path, { url }); await live.reload(); toast(url ? 'Picture updated' : 'Picture removed') }
  return <section className="card stack"><div><h2>Restaurant pictures</h2><p className="small muted">Cover and dish photos. Restaurants can also change their own.</p></div>
    <label className="field">Restaurant<select value={vid} onChange={e => setVid(e.target.value)}><option value="">Choose one</option>{list.data?.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}</select></label>
    {act.error && <Note alert>{act.error.message}</Note>}
    {vid && <Load live={live} h={70}>{v => <div className="list">{[{ key: 'cover', name: 'Cover', url: v.cover_url, path: `/admin/vendors/${v.id}/cover`, text: v.name }, ...v.items.map((i: any) => ({ key: i.id, name: i.name, url: i.image_url, path: `/admin/items/${i.id}/photo`, text: i.name }))].map(r => <div key={r.key} className="row between">
      <div className="row grow" style={{ flexWrap: 'nowrap' }}>{r.url ? <img src={r.url} alt="" style={thumb} /> : <span style={{ ...thumb, borderRadius: 0, background: 'none' }}><Dish text={r.text} /></span>}<div className="grow"><b>{r.name}</b><p className="small muted">{r.url ? 'Own photo' : 'No photo of its own'}</p></div></div>
      {may && <div className="row"><Picker label={r.url ? 'Replace' : 'Add'} max={1000} onUrl={url => act.go(() => set(r.path, url))} />{r.url && <button className="btn sm" disabled={act.busy} onClick={() => act.go(() => set(r.path, null))}>Remove</button>}</div>}</div>)}</div>}</Load>}</section>
}
