import { useParams } from 'react-router'
import { BRAND } from '../../../shared/brand.ts'
import { Note } from '../components/ui.tsx'

const DOCS: Record<string, { title: string; body: [string, string[]][] }> = {
  privacy: {
    title: 'Privacy notice', body: [
      ['What we hold', ['Your name, phone, email and saved addresses.', 'Your orders, receipts, ratings and support messages.', 'For riders: identity, licence and vehicle details, and location while carrying an order.']],
      ['Who sees it', ['The restaurant sees your food and order code, not your address.', 'Your assigned rider sees your name, phone and address until the delivery ends.', 'Paystack handles payment. We never receive your card number or Mobile Money PIN.', 'A small number of trained staff, whose actions are logged.']],
      ['Location', ['Your chosen browsing location stays on your device.', 'Rider location is shared with you only between pickup and delivery, and deleted after the retention period set by the operator (30 days by default).']],
      ['Your choices', ['Download your data or delete your account at any time from Account.', 'Financial records are kept as the law requires, without your name after deletion.']],
    ],
  },
  terms: {
    title: 'Terms of service', body: [
      ['Ordering', ['Each order is from one restaurant and is paid in full before it is prepared.', 'Prices, fees and any tax note are shown before you pay.', 'You can cancel free of charge until the restaurant accepts.']],
      ['Delivery', ['Times are estimates. Please be reachable on your phone.', 'Give your delivery PIN only when you have your food. It confirms you received it.']],
      ['Fair use', ['Do not misuse the service, other people’s accounts or refunds.', 'We may suspend accounts used for fraud or abuse.']],
    ],
  },
  refunds: {
    title: 'Refund rules', body: [
      ['Automatic, in full', ['The restaurant rejects your order or does not respond in time.', 'You cancel before the restaurant accepts, or we cancel for you.', 'You were charged twice, or after an order had closed.']],
      ['Reviewed by our team', ['Missing, wrong or unsafe items, reported from the order page.', 'A second person checks each of these refunds before it is sent.']],
      ['How it arrives', ['Refunds go back to the Mobile Money wallet or card you paid with. Timing depends on your provider.']],
    ],
  },
}
export function Legal() {
  const d = DOCS[useParams().doc ?? ''] ?? DOCS.privacy
  return <div className="wrap" style={{ paddingTop: 20 }}><article className="card prose" style={{ padding: 28, maxWidth: 760 }}><h1>{d.title}</h1><Note>Draft for {BRAND.name}. A Ghana-qualified adviser must review it before launch.</Note>{d.body.map(([h, ps]) => <section key={h} className="stack tight"><h2>{h}</h2><ul>{ps.map(p => <li key={p}>{p}</li>)}</ul></section>)}</article></div>
}
