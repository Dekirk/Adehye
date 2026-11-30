# SDLC traceability and test evidence

Build 1.0.0, 30 November 2026, Windows 11, Node 24.11. Run again with `npm run check`.

| SDLC item | Where | Automated evidence |
|---|---|---|
| FR01 register, verify, addresses, menus, cart, checkout | `api/auth.ts`, `api/customer.ts`, `pages/home, restaurant, basket` | access: accounts; orders: journey, server-side pricing |
| FR02 Paystack, receipts, tracking, support, refunds | `services/checkout.ts`, `refunds.ts`, `pages/orders, support` | orders: payments, exceptions; access: support |
| FR03 vendor onboarding, menu, stock, hours, accept/reject/ready | `api/vendor.ts`, `pages/vendor*` | access: isolation; orders: unavailable, stock, closed, rejection |
| FR04 rider profile, online, accept, navigate, PIN, earnings | `services/dispatch.ts`, `pages/rider` | orders: dispatch |
| FR05 vendors, riders, zones, fees, disputes, refunds, reports | `api/admin.ts`, `pages/admin*` | access: administration |
| Pictures managed by administrators (added at founder request) | `api/adminPhotos.ts`, `pages/adminPhotos` | photos: all |
| FR06 pricing, verification, dispatch, history, notifications, ledger | `services/*`, `jobs.ts` | orders: all; access: rules |

| Test | Result | How |
|---|---|---|
| T01 registration to checkout | Pass in automated tests and a desktop Chromium browser at phone size | **Not done: physical Android and iPhone** |
| T02 success, failure, pending, duplicate payments | Pass | Against the test payment page. **Not done: live Paystack** |
| T03 vendor isolation, unavailable items | Pass | API and database level |
| T04 two riders, stale GPS | Pass; stale-GPS warning is implemented but not driven in a browser | Unique indexes plus row lock |
| T05 admin access, audited refunds and roles | Pass | All admin routes probed as a customer and without MFA |
| T06 cancel, reject, reassign, refund keep ledger consistent | Pass | Ledger sums to zero after every path |
| T07 slow network, offline, push denied, install | Offline browsing pass; only public data found in the cache | **Not done: push on devices, install prompt, throttled network** |
| T08 load, dependency scan, access policy, restore | Core reads p95 23 ms, 20 users on a laptop; 0 npm vulnerabilities; policies pass; restore pass | **Not done: load on Vercel + Supabase** |

Acceptance examples: empty database shows a real empty state; only permitted people see a paid order's details; a duplicate webhook leaves one payment and one ledger entry. All automated.

Environments exercised: bundled Postgres (50 tests); PostgreSQL 19 as a non-superuser owner with Supabase's `anon`/`authenticated` roles present (49 tests; the local-backup one does not apply); the built Vercel function run on its own against that server. Six safeguards were deliberately removed one at a time (amount check, signature, price check, refund cap, MFA, address policy) and the tests failed each time, as they should.

Defects found and fixed while verifying in the browser: live updates stopped after reconnecting (regression test added); maps inside dialogs opened at world zoom; text over the plate on phones.

Not verified because the accounts do not exist yet: Supabase, Vercel, Paystack, SMTP/Resend, push delivery. The release criteria in SDLC 07 (staging end to end, user acceptance by owner, operations and finance, controlled real payments) remain for you to complete.
