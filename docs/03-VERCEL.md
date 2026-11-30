# 3. Vercel, Paystack, email and domain

Do guides 1 and 2 first. Vercel's free Hobby plan is for personal, non-commercial use; a business taking orders needs a paid plan or another host. Use Hobby only to try it.

## Import the project

1. vercel.com > sign in with GitHub > **Add New > Project** > import `adehye-delivery`.
2. Leave framework (**Other**), build command and output directory as they are; `vercel.json` sets them. Check **Settings > General > Node.js Version** is **24.x**.
3. Add the variables below **before** pressing Deploy. (If you deploy first, add them, then Deployments > ... > **Redeploy**. Variables apply only to new deployments.)

## Environment variables

Settings > Environment Variables. Give **Production** and **Preview** different values.

| Name | Production | Preview (testing) |
|---|---|---|
| `APP_ENV` | `production` | `staging` |
| `APP_URL` | `https://YOUR-DOMAIN` | your preview's stable branch URL |
| `DATABASE_URL` | production transaction pooler (6543) | **staging project's** transaction pooler |
| `PG_CA_CERT` | certificate text | same steps, staging project |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | production project | staging project |
| `SUPABASE_BUCKET` | `menu-images` | `menu-images` |
| `PAYSTACK_SECRET_KEY` | `sk_live_...` | `sk_test_...` |
| `SMTP_URL` or `RESEND_API_KEY` | see Email | same |
| `MAIL_FROM` | `Adehye <orders@YOUR-DOMAIN>` | same |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | from `npm run vapid` | another pair |
| `VAPID_SUBJECT` | `mailto:you@YOUR-DOMAIN` | same |
| `CRON_SECRET` | long random text | another one |
| `FUNCTION_REGION` | `lhr1` | `lhr1` |

Make a random secret in CMD: `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`

Never connect a Preview to the production database: preview code is untested.

## Right after connecting Vercel, in order

1. Deploy. Open `https://YOUR-PROJECT.vercel.app/healthz`. Expect `{"ok":true}`. Anything else: Vercel > **Logs**; the message names each missing variable.
2. **Settings > Domains**: add your domain and create the DNS records it shows. Wait for the tick.
3. Set `APP_URL` to that exact address and **Redeploy**. Payment returns and links use it.
4. Paystack (below).
5. Supabase Cron, guide 2 step 7.
6. Register on the live site with your own email, enter the emailed code, then on your computer (with `MIGRATE_URL` set): `npm run create-admin -- you@example.com`
7. Open `/admin`, scan the QR code. Then: create your **zone** > **Settings** (commission, fees) > grant a second person **Finance** under People. The site starts empty; restaurants apply at `/join/restaurant` and riders at `/join/rider`, and you approve them.
8. **Settings > Deployment Protection**: keep Preview deployments protected.

## Paystack

1. Complete business verification for a **Ghana** merchant with GHS and Mobile Money. Until approved, only test keys work.
2. **Settings > API Keys & Webhooks**, for Test and Live separately:

   | Field | Value |
   |---|---|
   | Callback URL | `https://YOUR-DOMAIN/pay/return` |
   | Webhook URL | `https://YOUR-DOMAIN/webhooks/paystack` |

3. Only the **secret** key is used, on the server. There is no public key in this app.
4. Test on staging with Paystack's published test numbers: success, decline, close the page, refund. Then, with consenting pilot participants, one small real payment and one real refund. Compare Admin > Money > **Compare with provider**.

## Email (verification codes)

Without it nobody can finish registering.
- Quick start: a Gmail account with 2-step verification > App passwords > create one. `SMTP_URL=smtps://you%40gmail.com:APPPASSWORD@smtp.gmail.com:465`, `MAIL_FROM=you@gmail.com`. Low daily limits.
- For launch: Resend or another provider with your domain verified (SPF, DKIM).

## Push and maps

Push works once the VAPID keys are set; on iPhone the person must add the app to the home screen first. OpenStreetMap's public tiles are fine for testing and a small pilot; before growth, take a plan with a tile provider and set `TILE_URL`.

## Publishing updates

Pushing a branch makes a preview. Merging to `main` publishes. Rollback: Deployments > previous > **Instant Rollback**. Database changes are not rolled back, so migrations must only add.

## Checks if something fails

| Symptom | Look at |
|---|---|
| "Service is starting or not configured" | Vercel Logs: missing variable, wrong `DATABASE_URL`, unencoded password symbol |
| `self-signed certificate` in logs | `PG_CA_CERT` missing or cut short |
| Paid, but order says awaiting payment | Webhook URL, live/test key mix-up, then Cron |
| Photos do not upload | Bucket name, service key |
| Photos upload but do not show | `SUPABASE_URL` was missing at build: redeploy |
| Offers never expire, refunds stuck on approved | Supabase Cron not running |
| "Cross-site request refused" | `APP_URL` is not the address in the browser |
