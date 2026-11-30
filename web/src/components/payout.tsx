import { ghs } from '../../../shared/domain.ts'
import { put } from '../lib/api.ts'
import { useApp } from '../lib/state.tsx'
import { Form, Status, when } from './ui.tsx'

export function PayoutForm({ value, path }: { value: any; path: string }) {
  const { toast } = useApp()
  return <section className="card"><h2 style={{ marginBottom: 12 }}>Payout account</h2><Form label="Save payout account" onSubmit={async d => { await put(path, { network: d.network, number: d.number, holder: d.holder }); toast('Payout account saved') }}><div className="grid2"><label className="field">Network<select name="network" defaultValue={value?.network ?? 'MTN'}><option>MTN</option><option>Telecel</option><option>AirtelTigo</option></select></label><label className="field">Mobile Money number<input name="number" type="tel" required defaultValue={value?.number} /></label><label className="field">Registered name<input name="holder" required minLength={2} defaultValue={value?.holder} /></label></div></Form></section>
}
export function Settled({ list }: { list: any[] }) {
  if (!list.length) return null
  return <section className="card"><h2>Payouts</h2><div className="list">{list.map(s => <div key={s.id} className="row between"><span className="num"><b>{ghs(s.amount)}</b> <span className="small muted">{when(s.paid_at ?? s.created_at)}{s.external_ref && `, ref ${s.external_ref}`}</span></span><Status s={s.status}>{s.status === 'requested' ? 'Being paid' : undefined}</Status></div>)}</div></section>
}
