# Operations

## Before taking real money

- [ ] Founder approves name, zones, commission, fees, staffing and budget (SDLC 09)
- [ ] Ghana adviser reviews privacy notice, terms, refund rules (`web/src/pages/legal.tsx` are drafts), data protection registration, tax, permits, contracts
- [ ] Paystack Ghana merchant approved; callback and webhook set; real payment and refund checked with consenting participants
- [ ] Support phone and email set in `shared/brand.ts`
- [ ] Two administrators with MFA (one finance); provider accounts have MFA and billing alerts
- [ ] Supabase backups active and one restore completed; Cron returning 200
- [ ] Uptime monitor on `https://YOUR-DOMAIN/healthz`; on-call contact and severity levels agreed
- [ ] Tested on real Android and iPhone: register, order, install, push denied, slow network, GPS with screen locked
- [ ] Rehearsal with staff on staging; 5 to 10 vendors and riders onboarded with contracts and ID checks

## Routine

| When | Do |
|---|---|
| Daily | Admin > Money > Compare with provider (yesterday). Refunds, failed payments, support, manual dispatch |
| Weekly | Scorecard (90% delivered, 85% on time, positive contribution), vendor availability, Vercel and Supabase security alerts |
| Monthly | `npm outdated`, `npm audit`, costs, staff roles, retention |
| Quarterly | Restore drill, incident exercise, partner feedback |

Proposed recovery targets: RPO 24 h, RTO 4 h, once drills pass.

## Incidents

1. **Payments, access or dispatch failing**: Admin > Overview > switch checkout off. Active orders continue.
2. Tell operations; keep serving active orders by phone if needed.
3. Vercel > Instant Rollback. Fix data forward with a new migration; never delete transactions.
4. Reconcile, then reopen.

- **Refund shows Failed**: look it up in Paystack first. It may have gone through; only then press "Checked, retry".
- **Payment mismatch**: do not mark anything by hand. Check the reference in Paystack and refund there if needed.
- **Payout details changed**: call the partner on their known number before paying.
- **Suspected breach**: rotate keys (Paystack, Supabase, CRON_SECRET), `delete from sessions;` in SQL, keep logs, get legal advice on notification duties.

## Known limits

- Browser GPS stops when the rider's phone locks or the app is in the background. The customer sees how old the location is. A native rider app is the fix if the pilot needs it.
- Email verification only; riders' identity documents are checked by people.
- Rider distance is straight-line; navigation opens Google Maps.
- Scale: built for a pilot. The catalogue loads all approved restaurants at once; add paging beyond a few hundred.
