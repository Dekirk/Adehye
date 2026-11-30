import { useState } from 'react'
import { post, put } from '../lib/api.ts'
import { SpotPicker } from './place.tsx'
import { Form } from './ui.tsx'
import { ApiError } from '../lib/api.ts'

export function AddressForm({ value, start, onSaved, onCancel }: { value?: any; start?: { lat: number; lng: number } | null; onSaved(a: any): void; onCancel?(): void }) {
  const [p, setP] = useState<{ lat: number; lng: number } | null>(value ?? start ?? null)
  return <div className="stack"><SpotPicker value={p} onChange={setP} />
    <Form label="Save address" onSubmit={async d => {
      if (!p) throw new ApiError(0, 'Drop a pin on the map so the rider can find you.', 'pin')
      const b = { label: d.label, line: d.line, landmark: d.landmark, digital_address: d.digital_address, notes: d.notes, lat: p.lat, lng: p.lng }
      onSaved(value ? await put('/addresses/' + value.id, b) : await post('/addresses', b))
    }}>
      <div className="grid2"><label className="field">Name it<input name="label" required maxLength={30} defaultValue={value?.label} placeholder="Home, Hall 7, Office" /></label>
        <label className="field">GhanaPost GPS<input name="digital_address" maxLength={20} defaultValue={value?.digital_address} placeholder="AK-039-5028" /></label></div>
      <label className="field">House and street<input name="line" required minLength={3} maxLength={160} defaultValue={value?.line} autoComplete="street-address" /></label>
      <label className="field">Nearest landmark<input name="landmark" maxLength={120} defaultValue={value?.landmark} placeholder="Opposite the Goil station" /></label>
      <label className="field">Directions for the rider<input name="notes" maxLength={200} defaultValue={value?.notes} placeholder="Black gate, call on arrival" /></label>
    </Form>{onCancel && <button className="btn ghost" onClick={onCancel}>Cancel</button>}</div>
}
