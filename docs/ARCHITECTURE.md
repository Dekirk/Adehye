# Architecture

```
Browser (one PWA, four roles)
   |  HTTPS, HttpOnly session cookie
Hono API  (Vercel function, or plain Node: npm start)
   |-- services: orders, checkout, refunds, dispatch, ledger
   |-- jobs: POST /api/cron (Supabase Cron) or an internal loop on plain Node
PostgreSQL (Supabase)   Paystack   Supabase Storage   Email   Web Push   Map tiles
```

Locally and in tests the same SQL runs on a bundled Postgres (PGlite), so no accounts are needed. On plain Node, live updates use server-sent events and one process; on Vercel, pages poll every 8 seconds.

## Choices that differ from the SDLC

| SDLC | Here | Why |
|---|---|---|
| Supabase Auth | Own sign-in (scrypt, hashed session tokens, email codes, TOTP for admins) | Enforced admin MFA, audited roles, runs and is tested without an account |
| Supabase Realtime | Polling on Vercel, SSE on Node | Vercel functions cannot hold connections; avoids exposing table access to browsers |
| Green, cream and orange palette | Gold, white, black | Founder's decision |
| Phone verification | Email verification; phone format checked | Needs a paid SMS provider; see guide 4 |
| Vendor/rider payouts | Amounts calculated, approved and recorded; money is sent by finance outside the app | SDLC 05: do not assume transfers until the merchant account is verified |

## Order states

```
pending_payment -> paid -> accepted -> preparing -> ready -> picked_up -> delivered
      |             |         \___________ admin: cancelled -> refunded ______/
payment_failed   rejected (vendor, or no answer in time) -> refunded
                 cancelled (customer before acceptance)  -> refunded
```

## Payment sequence

```
Browser  -> API: create order (idempotency key, expected total)   API recalculates, reserves stock
Browser  -> API: pay          API -> Paystack: initialize (unique reference)
Browser  -> Paystack: Mobile Money or card
Paystack -> API: signed webhook ---\
Browser  -> API: check-payment -----+-> confirmPayment: verify with Paystack, match GHS + amount,
Cron     -> API: unconfirmed -------/   lock order, mark once, post ledger, tell the kitchen
Mismatch -> held for finance.  Paid twice or too late -> refunded automatically.
```

## Dispatch sequence

```
Vendor accepts -> offer to all free, online, approved riders in the zone (60 s)
Rider accepts  -> order row locked; unique indexes allow one rider per order and one order per rider
Nobody accepts -> new round, 3 times -> "manual": operations assigns
Rider collects (only when ready) -> GPS shared with customer -> customer PIN -> delivered
PIN wrong 5 times -> locked; operations confirms with an audited note
```

## Who can read what (row-level security, default deny)

| Data | Customer | Vendor | Rider | Admin (MFA) |
|---|---|---|---|---|
| Order, items, history | own | own store, once paid | assigned | all |
| Delivery address, phone | own | no | only while delivering | all |
| Delivery PIN | own | no | no | no |
| Payments, refunds | own | no | no | all |
| Rider location | after pickup, until delivered | no | own | all |
| Ledger | no | own payable | own payable | all |
| Payout account | no | own store | own | all |
| Support cases | own | own | own | all |
| Audit log | no | no | no | all |
| Users, sessions, codes, settings | no direct access for anyone: server only | | | |

Writes: none for the restricted role. Every write goes through server functions that check the actor.

Admin scopes: `admin_super` everything; `admin_ops` orders, partners, zones, pictures, support, pausing checkout; `admin_finance` refunds, payouts, reconciliation. With dual approval on, the person who requests a refund or payout cannot approve it.

## Ledger accounts

`provider_clearing` `customer_funds` `vendor_payable` `rider_payable` `commission` `delivery_margin` `service_fee` `processing_fee` `refund_expense`. Capture holds the customer's money as a liability; delivery splits it; refunds and payouts reverse it. SDLC example (GHS 60 + 12) is a test.
