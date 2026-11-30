import { useState } from 'react'
import { useNavigate } from 'react-router'
import { CUISINES } from '../../../shared/domain.ts'
import { ApiError, post } from '../lib/api.ts'
import { useApp } from '../lib/state.tsx'
import { SpotPicker } from '../components/place.tsx'
import { Empty, Form } from '../components/ui.tsx'

export function CuisinePick({ value, set }: { value: string[]; set(v: string[]): void }) {
  return <div className="row" role="group" aria-label="What you cook">{CUISINES.map(c => <button type="button" key={c} className="pill" style={{ minHeight: 38, cursor: 'pointer', background: value.includes(c) ? 'var(--gold)' : '#fff' }} aria-pressed={value.includes(c)} onClick={() => set(value.includes(c) ? value.filter(x => x !== c) : value.length < 5 ? [...value, c] : value)}>{c}</button>)}</div>
}
export function JoinVendor() {
  const { refresh } = useApp(), nav = useNavigate()
  const [spot, setSpot] = useState<any>(null), [cu, setCu] = useState<string[]>([])
  return <div className="wrap narrow stack" style={{ paddingTop: 20 }}><h1>Add your restaurant</h1><p>We review every kitchen before it goes live. You can set up your menu as soon as you are approved.</p><section className="card">
    <Form label="Send application" onSubmit={async d => { if (!spot) throw new ApiError(0, 'Drop a pin where riders collect food.', 'pin'); await post('/vendor/apply', { name: d.name, description: d.description, phone: d.phone, address: d.address, permit_no: d.permit_no, ...{ lat: spot.lat, lng: spot.lng }, cuisines: cu }); await refresh(); nav('/vendor') }}>
      <label className="field">Restaurant name<input name="name" required minLength={2} maxLength={80} /></label><label className="field">In a sentence<input name="description" maxLength={300} placeholder="Charcoal jollof and grilled tilapia since 2009" /></label>
      <div className="grid2"><label className="field">Kitchen phone<input name="phone" type="tel" required /></label><label className="field">FDA or assembly permit number<input name="permit_no" maxLength={60} /><small>We check this before approval</small></label></div>
      <label className="field">Address<input name="address" required minLength={3} maxLength={200} /></label>
      <div className="field">What you cook (up to 5)<CuisinePick value={cu} set={setCu} /></div><div className="field">Pickup point<SpotPicker value={spot} onChange={setSpot} icon="shop" /></div>
    </Form></section></div>
}
export function JoinRider() {
  const { user, refresh } = useApp()
  const [vehicle, setVehicle] = useState('motorbike')
  if (user?.rider && user.rider !== 'rejected') return <div className="wrap narrow" style={{ paddingTop: 20 }}><div className="card"><Empty title={user.rider === 'approved' ? 'You are approved' : user.rider === 'pending' ? 'We are checking your details' : 'Your profile is suspended'} text={user.rider === 'pending' ? 'We will notify you here when you are approved.' : user.rider === 'approved' ? 'Open Ride to go online.' : 'Contact support.'} /></div></div>
  return <div className="wrap narrow stack" style={{ paddingTop: 20 }}><h1>Ride with us</h1><p>We check every rider's identity and licence. Only our operations team sees these details.</p><section className="card"><Form label="Send application" onSubmit={async d => { await post('/rider/apply', { vehicle, plate: d.plate ?? '', licence_no: d.licence_no ?? '', id_no: d.id_no }); await refresh() }}>
    <label className="field">Vehicle<select value={vehicle} onChange={e => setVehicle(e.target.value)}><option value="motorbike">Motorbike</option><option value="bicycle">Bicycle</option><option value="car">Car</option></select></label>
    {vehicle !== 'bicycle' && <div className="grid2"><label className="field">Number plate<input name="plate" required maxLength={20} /></label><label className="field">Driving licence number<input name="licence_no" required maxLength={40} /></label></div>}
    <label className="field">Ghana Card number<input name="id_no" required minLength={4} maxLength={40} placeholder="GHA-000000000-0" /></label></Form></section></div>
}
