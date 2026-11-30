// Business rules shared by server and client. Money is always integer pesewas (GHS 1 = 100 pesewas).
export type OrderStatus =
  | 'pending_payment' | 'payment_failed' | 'paid' | 'accepted' | 'preparing' | 'ready'
  | 'picked_up' | 'delivered' | 'rejected' | 'cancelled' | 'refunded'
export type Actor = 'customer' | 'vendor' | 'rider' | 'admin' | 'system'

/** SDLC 05: only authorised actors may make each transition. Anything absent here is refused. */
export const TRANSITIONS: Record<OrderStatus, Partial<Record<OrderStatus, Actor[]>>> = {
  pending_payment: { paid: ['system'], payment_failed: ['system'], cancelled: ['customer', 'system', 'admin'] },
  payment_failed: { paid: ['system'], pending_payment: ['customer', 'system'], cancelled: ['customer', 'system', 'admin'] },
  paid: { accepted: ['vendor'], rejected: ['vendor', 'system'], cancelled: ['customer', 'admin'] },
  accepted: { preparing: ['vendor'], cancelled: ['admin'] },
  preparing: { ready: ['vendor'], cancelled: ['admin'] },
  ready: { picked_up: ['rider'], cancelled: ['admin'] },
  picked_up: { delivered: ['rider', 'admin'], cancelled: ['admin'] },
  delivered: {},
  rejected: { refunded: ['system'] },
  cancelled: { refunded: ['system'] },
  refunded: {},
}
export function canTransition(from: OrderStatus, to: OrderStatus, actor: Actor) {
  return TRANSITIONS[from]?.[to]?.includes(actor) ?? false
}
export const STATUS_LABEL: Record<OrderStatus, string> = {
  pending_payment: 'Awaiting payment', payment_failed: 'Payment failed', paid: 'Waiting for restaurant',
  accepted: 'Accepted', preparing: 'Being prepared', ready: 'Ready for pickup', picked_up: 'On the way',
  delivered: 'Delivered', rejected: 'Rejected by restaurant', cancelled: 'Cancelled', refunded: 'Refunded',
}
export const ACTIVE: OrderStatus[] = ['paid', 'accepted', 'preparing', 'ready', 'picked_up']
export const CLOSED: OrderStatus[] = ['delivered', 'rejected', 'cancelled', 'refunded']

export interface Settings {
  commission_bps: number; rider_share_bps: number; service_fee: number; checkout_paused: boolean
  offer_seconds: number; offer_rounds: number; vendor_accept_minutes: number; payment_expiry_minutes: number
  dual_approval: boolean; location_retention_days: number; tax_note: string
}
export const DEFAULT_SETTINGS: Settings = {
  commission_bps: 1500, rider_share_bps: 7500, service_fee: 0, checkout_paused: false,
  offer_seconds: 60, offer_rounds: 3, vendor_accept_minutes: 10, payment_expiry_minutes: 30,
  dual_approval: true, location_retention_days: 30, tax_note: 'Menu prices include any taxes charged by the restaurant.',
}
/** Basis points: 1500 = 15%. */
export const bps = (amount: number, b: number) => Math.round((amount * b) / 10000)

export interface Fees {
  subtotal: number; delivery_fee: number; service_fee: number; discount: number; tax: number; total: number
  commission: number; vendor_payable: number; rider_payable: number
}
export function computeFees(i: {
  subtotal: number; distanceM: number; baseFee: number; perKm: number; commissionBps: number; riderShareBps: number; serviceFee: number
}): Fees {
  // The distance part is rounded up to the nearest 50 pesewas so customers see tidy prices.
  const delivery_fee = i.baseFee + Math.ceil((i.perKm * i.distanceM) / 1000 / 50) * 50
  const commission = bps(i.subtotal, i.commissionBps)
  return {
    subtotal: i.subtotal, delivery_fee, service_fee: i.serviceFee, discount: 0, tax: 0,
    total: i.subtotal + delivery_fee + i.serviceFee,
    commission, vendor_payable: i.subtotal - commission, rider_payable: bps(delivery_fee, i.riderShareBps),
  }
}
export function distanceM(aLat: number, aLng: number, bLat: number, bLng: number) {
  const r = Math.PI / 180, dLat = (bLat - aLat) * r, dLng = (bLng - aLng) * r
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * r) * Math.cos(bLat * r) * Math.sin(dLng / 2) ** 2
  return Math.round(2 * 6371000 * Math.asin(Math.sqrt(h)))
}
export interface Hours { dow: number; open_min: number; close_min: number }
/** Ghana is UTC+0 all year, so UTC day and minute are local time. Closing at or before opening means past midnight. */
export function isOpenAt(hours: Hours[], at: Date) {
  const dow = at.getUTCDay(), m = at.getUTCHours() * 60 + at.getUTCMinutes()
  return hours.some(h => {
    if (h.close_min > h.open_min) return h.dow === dow && m >= h.open_min && m < h.close_min
    return (h.dow === dow && m >= h.open_min) || (h.dow === (dow + 6) % 7 && m < h.close_min)
  })
}
export function normalisePhone(p: string): string | null {
  const d = p.replace(/[\s\-().]/g, '')
  const m = /^(?:\+?233|0)([235]\d{8})$/.exec(d)
  return m ? '+233' + m[1] : null
}
export const ghs = (p: number) =>
  'GH₵' + (p / 100).toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
export const STALE_LOCATION_SECONDS = 90
export const CUISINES = ['Jollof', 'Waakye', 'Fufu', 'Banku', 'Kenkey', 'Rice', 'Grills', 'Chicken', 'Pizza', 'Burgers', 'Snacks', 'Drinks'] as const
