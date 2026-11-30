# Project rules (attach this to every AI chat)

Food delivery PWA for Kumasi, Ghana. Roles: customer, vendor, rider, admin. TypeScript, React 19, Hono, PostgreSQL (Supabase), Paystack, hosted on Vercel functions. No ORM, no CSS framework, no state library.

## Layout
- `shared/` rules used by both sides: `domain.ts` (statuses, transitions, fees), `brand.ts`
- `server/api/*.ts` routes: check who is asking, validate with zod, call a service
- `server/services/*.ts` business logic. `server/db.ts` database. `server/migrations/*.sql` schema
- `web/src/pages`, `web/src/components`, `web/src/lib` the app; `web/src/styles.css` all styling
- `tests/` run with `npm test`. `npm run check` must pass before anything is merged

## Never break these
1. Money is integer pesewas. Never floats. `ghs()` only for display.
2. Prices, fees and totals are computed on the server (`price()`); the browser's numbers are only compared.
3. An order becomes paid only in `confirmPayment()`, after asking the provider and matching GHS and amount. Everything there is idempotent.
4. Order status changes only through `transition()`; allowed moves are in `TRANSITIONS`.
5. Ledger entries are append-only, double-entry and sum to zero per transaction. Use `server/services/ledger.ts`.
6. Writes happen inside `run((q, fx) => ...)`. Inside it use only `q`, never `db()`, and never call the network. Put notifications in `fx`.
7. User-facing reads of private data use `db().asUser(viewer(m), ...)` so row-level security applies. Admin reads start with `admin(c, ...)`.
8. Every route calls `me`, `verified`, `member`, `rider` or `admin` unless it is truly public. Use `$1` parameters, never string-built SQL from input.
9. Migrations: add a new numbered file; never edit an applied one; every table has RLS.
10. Serverless: no shared memory, no timers for real work, finish async work before replying. Recurring work goes in `server/jobs.ts`.
11. Service worker caches only public assets and `/api/catalogue*`. Never private data; never queue writes or payments.
12. Secrets stay in environment variables on the server. Nothing secret in `web/` or `shared/`.
13. Never delete or weaken a test to get green.

## Style
- Import with `.ts`/`.tsx` extensions. `erasableSyntaxOnly`: no enums, namespaces or parameter properties.
- Errors: `bad`, `conflict`, `forbidden`, `notFound` with a plain sentence the user can act on.
- Design: gold ground, white objects, black ink and the single committing action. No other interface colours. Never white text on gold. Reuse `components/ui.tsx`, `art.tsx` and existing CSS classes. Works at 320px; touch targets 44px; visible focus; loading, empty and error states on every screen.
- Wording: plain, short, active. No invented data in production screens.
- Change as little as possible. No new dependency without asking.
