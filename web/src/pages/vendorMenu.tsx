import { useState } from 'react'
import { ghs } from '../../../shared/domain.ts'
import { del, patch, post, put, useLive } from '../lib/api.ts'
import { uploadTo } from '../lib/upload.ts'
import { Dish, Icon } from '../components/art.tsx'
import { Empty, Form, Load, Note, Sheet, Switch, useAction } from '../components/ui.tsx'

export const uploadImage = (vid: string, file: File) => uploadTo(`/vendor/${vid}/images`, file)
export function Menu({ vid }: { vid: string }) {
  const live = useLive('/vendor/' + vid, [], 0)
  const [edit, setEdit] = useState<any>(null), [cat, setCat] = useState(false)
  const { error, go, busy } = useAction()
  return <Load live={live}>{v => {
    const groups = [...v.categories.map((c: any) => ({ ...c, items: v.items.filter((i: any) => i.category_id === c.id) })), { id: '', name: v.categories.length ? 'No category' : 'Dishes', items: v.items.filter((i: any) => !i.category_id) }]
    return <div className="stack"><div className="row"><button className="btn gold" style={{ background: '#fff' }} onClick={() => setEdit({ available: true })}><Icon n="plus" size={19} />Add dish</button><button className="btn" onClick={() => setCat(true)}>Add category</button></div>{error && <Note alert>{error.message}</Note>}
      {!v.items.length && <div className="card"><Empty title="Your menu is empty" text="Add your first dish. Customers see it as soon as you are open." /></div>}
      {groups.filter(g => g.items.length || g.id).map(g => <section key={g.id} className="card"><div className="row between"><h2>{g.name}</h2>{g.id && !g.items.length && <button className="btn sm" onClick={() => go(async () => { await del(`/vendor/${vid}/categories/${g.id}`); await live.reload() })}>Remove</button>}</div><div className="list">{g.items.map((i: any) => <div key={i.id} className="row between"><div className="row grow" style={{ flexWrap: 'nowrap' }}><span style={{ width: 54, height: 54, borderRadius: 12, overflow: 'hidden', flex: 'none', background: 'var(--gold-pale)' }}>{i.image_url ? <img src={i.image_url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <Dish text={i.name} />}</span><div className="grow"><b>{i.name}</b><p className="small muted num">{ghs(i.price)}{i.stock !== null && `, ${i.stock} left`}</p></div></div><div className="row"><Switch on={i.available} disabled={busy} onChange={on => go(async () => { await patch(`/vendor/${vid}/items/${i.id}`, { available: on }); await live.reload() })}>{i.available ? 'On' : 'Sold out'}</Switch><button className="btn sm" onClick={() => setEdit(i)}>Edit</button></div></div>)}</div></section>)}
      {cat && <Sheet title="New category" onClose={() => setCat(false)}><Form label="Add category" onSubmit={async d => { await post(`/vendor/${vid}/categories`, { name: d.name }); setCat(false); await live.reload() }}><label className="field">Name<input name="name" required maxLength={40} placeholder="Soups, Grills, Drinks" /></label></Form></Sheet>}
      {edit && <ItemEditor vid={vid} item={edit} cats={v.categories} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); void live.reload() }} />}</div>
  }}</Load>
}
function ItemEditor({ vid, item, cats, onClose, onSaved }: { vid: string; item: any; cats: any[]; onClose(): void; onSaved(): void }) {
  const [img, setImg] = useState<string | null>(item.image_url ?? null)
  const { busy, error, go } = useAction()
  return <Sheet title={item.id ? 'Edit dish' : 'Add dish'} onClose={onClose}>
    <Form label={busy ? 'Uploading photo' : 'Save dish'} onSubmit={async d => {
      const b = { name: d.name, description: d.description, price: Math.round(Number(d.price) * 100), category_id: d.category || null, image_url: img, available: item.available ?? true, stock: d.stock === '' ? null : Number(d.stock) }
      await (item.id ? put(`/vendor/${vid}/items/${item.id}`, b) : post(`/vendor/${vid}/items`, b)); onSaved()
    }}>
      <label className="field">Dish<input name="name" required minLength={2} maxLength={80} defaultValue={item.name} /></label><label className="field">Description<textarea name="description" maxLength={300} defaultValue={item.description} /></label>
      <div className="grid2"><label className="field">Price (GH₵)<input name="price" type="number" required min="0.5" step="0.01" inputMode="decimal" defaultValue={item.price ? item.price / 100 : ''} /></label><label className="field">Portions left<input name="stock" type="number" min={0} inputMode="numeric" defaultValue={item.stock ?? ''} /><small>Leave empty if unlimited</small></label></div>
      <label className="field">Category<select name="category" defaultValue={item.category_id ?? ''}><option value="">None</option>{cats.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      <div className="field">Photo{img && <img src={img} alt="" style={{ borderRadius: 14, maxHeight: 180, objectFit: 'cover', width: '100%' }} />}<input type="file" accept="image/*" onChange={e => { const f = e.target.files?.[0]; if (f) void go(async () => setImg(await uploadImage(vid, f))) }} />{!img && <small>Without a photo we show the site picture for that dish, or a plain plate.</small>}{error && <Note alert>{error.message}</Note>}</div>
    </Form>
    {item.id && <button className="btn ghost" onClick={() => go(async () => { await del(`/vendor/${vid}/items/${item.id}`); onSaved() }, 'Dish removed')}>Remove dish from menu</button>}</Sheet>
}
