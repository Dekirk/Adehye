# Adehye food delivery

A multi-vendor food delivery PWA for Kumasi, built from `Delivery_Platform_SDLC.pdf` (v1.0). One app, four roles: customer, restaurant, rider, administrator. Gold leads, then white, then black.

"Adehye" (Twi for *royal*) is a working name. Change it in `shared/brand.ts`.

## Try it now (Windows, no accounts needed)

Install [Node.js 24](https://nodejs.org), open this folder in CMD and run:

```
npm ci
npm run build
npm run staging
```

Open http://localhost:8787. The password for every sample account is in `scripts/fixtures.ts`.

| Account | What it shows |
|---|---|
| customer@staging.test | Ordering, payment, tracking |
| vendor@staging.test | Order board, menu, hours, earnings |
| rider@staging.test | Offers, pickup, PIN delivery |
| admin@staging.test | Everything; scan the QR code with an authenticator app |
| finance@staging.test | Second approver for refunds and payouts |

To see several roles at once, use different browsers or a private window. Delete `data-staging` to reset. `npm run dev` starts an empty system for coding at http://localhost:5173.

## Change the pictures

Sign in as an administrator and open **Admin > Pictures**. Add, replace or remove the home page picture, dish pictures, restaurant covers and dish photos. Changes show immediately; no code or redeploy.

## Put it online, in this order

1. [GitHub, using CMD](docs/01-GITHUB.md)
2. [Supabase](docs/02-SUPABASE.md)
3. [Vercel, Paystack, email, domain](docs/03-VERCEL.md)
4. [Improving it with a free Claude account](docs/04-PROMPTING-CLAUDE.md)

Also: [architecture and access policy](docs/ARCHITECTURE.md), [operations and launch checklist](docs/OPERATIONS.md), [SDLC traceability and test evidence](docs/TRACEABILITY.md).

## Commands

| Command | Does |
|---|---|
| `npm run check` | Types, tests and build. Run before every push |
| `npm test` | Tests only |
| `npm run dev` / `npm run staging` | Empty coding copy / sample-data copy |
| `npm run migrate` | Applies database changes to Supabase |
| `npm run create-admin -- email` | Makes the first administrator |
| `npm run vapid` | Creates push notification keys |
| `npm run backup`, `npm run restore-drill -- file` | Local backup and proof that it restores |
| `npm run loadtest` | Read latency under load |
| `npm run icons` | Redraws app icons after a brand change |
