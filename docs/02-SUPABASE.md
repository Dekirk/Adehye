# 2. Connect Supabase

Menu names in dashboards move around; if one differs, search the dashboard for the **bold** word.

## What Supabase does here

| Supabase feature | Used? | How |
|---|---|---|
| Database (PostgreSQL) | Yes | All data, with row-level security |
| Storage | Yes | Menu photos |
| Cron | Yes | Wakes background work every 10 seconds |
| Auth | **No** | The app has its own sign-in, because the SDLC needs enforced administrator MFA, audited roles and shared sessions for all four roles. Passwords are scrypt-hashed in the `users` table |
| Realtime, auto REST API | No | On Vercel the app checks for updates every 8 seconds. Table access for the public REST roles is revoked |

## Steps

1. supabase.com > **New project**. Region: **London (eu-west-2)**, so it is beside the Vercel function. Save the database password in a password manager. Turn on MFA for your Supabase account. Make **two projects**: `adehye-staging` and `adehye-production`.
2. **Connect** (top bar) > copy two strings and put your password in each. If it contains symbols such as `@ # / :`, URL-encode them (`@` becomes `%40`).
   - **Session pooler**, port **5432** > your computer's `.env` as `MIGRATE_URL`
   - **Transaction pooler**, port **6543** > Vercel as `DATABASE_URL`
3. Create the tables from CMD:

   ```cmd
   cd /d C:\path\to\adehye-delivery
   copy .env.example .env
   notepad .env
   npm run migrate
   ```

   Expect: `Migrations applied: 001_init.sql, 002_serverless.sql, 003_site_photos.sql` and `Row-level security is on for every table`.
4. **Project Settings > Database > SSL configuration**: download the certificate. Its whole text, including the BEGIN and END lines, becomes `PG_CA_CERT` in Vercel. Also turn on **Enforce SSL**.
5. **Storage > New bucket**: name `menu-images` (it also holds the pictures you manage in Admin > Pictures), **Public bucket on**, file size limit 2 MB, allowed types `image/jpeg, image/png, image/webp`. Add no upload policies; only the server uploads.
6. **Project Settings > API keys**: copy the project URL (`SUPABASE_URL`) and the **secret** or **service_role** key (`SUPABASE_SERVICE_ROLE_KEY`) to Vercel. That key bypasses every rule: it never goes in the browser code, GitHub, a screenshot or an AI chat.
7. After Vercel is live (guide 3), schedule the background work. **Integrations > Cron** (enable), **Database > Extensions** enable `pg_net`, then **SQL Editor**, with your domain and `CRON_SECRET`:

   ```sql
   select cron.schedule('adehye-tick', '10 seconds', $$
     select net.http_post(url := 'https://YOUR-DOMAIN/api/cron',
       headers := '{"Authorization":"Bearer YOUR-CRON-SECRET"}'::jsonb, body := '{}'::jsonb, timeout_milliseconds := 25000) $$);
   select cron.schedule('adehye-slow', '*/5 * * * *', $$
     select net.http_post(url := 'https://YOUR-DOMAIN/api/cron?job=slow',
       headers := '{"Authorization":"Bearer YOUR-CRON-SECRET"}'::jsonb, body := '{}'::jsonb, timeout_milliseconds := 25000) $$);
   select cron.schedule('adehye-cleanup', '17 3 * * *', $$
     delete from cron.job_run_details where end_time < now() - interval '2 days' $$);
   ```

   Check after a minute: `select status_code, content from net._http_response order by id desc limit 5;` should show `200`. **Without this, unanswered orders are not refunded, offers do not move to the next rider and refunds stall.**
   To change the domain later, run the same statements again: the same job name replaces the old one.

## URL and redirect settings

Because sign-in is the app's own, **no Supabase redirect is needed for the app to work**. Setting these is harmless and keeps the project ready if you adopt Supabase Auth later:

| Authentication > URL Configuration | Value |
|---|---|
| Site URL | `https://YOUR-DOMAIN` |
| Redirect URLs | `https://YOUR-DOMAIN/**` , `http://localhost:5173/**` , `http://localhost:8787/**` |

Also set **Authentication > Sign In / Providers > Allow new users to sign up: off**, since nothing uses it.

The URLs that *do* matter are in guide 3: `APP_URL` in Vercel, and the Paystack callback and webhook.

## Changing the database later

- Never edit `001_init.sql` or any file already applied. Add `004_what_it_does.sql`.
- A new table needs `enable row level security`, a policy, and revokes for `anon` and `authenticated`. Copy the pattern in `002_serverless.sql`.
- Order: `npm test`, migrate **staging**, check the Vercel preview, migrate **production**, then merge.
- Do not edit tables by hand in the dashboard; the code will not know.

## Backups

Daily backups depend on your Supabase plan, and the free plan has none you can restore from; it may also pause inactive projects. For real orders use a paid plan. Either way, keep your own copy (install PostgreSQL tools, then):

```cmd
pg_dump "YOUR-SESSION-POOLER-STRING" -Fc -f backup.dump
```

Restore it to the **staging** project each quarter to prove it works, and check `select sum(amount) from ledger_entries;` is 0.
