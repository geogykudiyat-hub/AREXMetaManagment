# AREX Meta Management

Next.js on Vercel with a Supabase Postgres database. Sign-in: e-mail and password, then a 6-digit code by e-mail
(Resend). Trusted browsers skip the code for 30 days; sessions end after 12 hours unused. There is no sign-up page.

## On your computer

1. `cp .env.example .env.local` and fill in `DIRECT_URL` (and `DATABASE_URL`; locally both may be the owner login).
2. `npm run db:migrate` — creates the tables, the `arex_meta_management_app` login and the Row Level Security lock.
3. `npm run db:create-admin` — the first administrator.
4. `npm run dev` and open http://localhost:3000. Without Resend set up, test mode is on: the code is `123456`.

## Supabase

1. New project (region near your users; Vercel's region is `bom1` (Mumbai) in vercel.json, matching Supabase ap-south-1 — change both together).
2. Project Settings → Data API: turn it **off**. Nothing in the app uses it.
3. Project → Connect → **Session pooler** (port 5432): that string is `DIRECT_URL` in `.env.local` (never in Vercel).
4. `npm run db:migrate`, then `npm run db:app-login` — it prints the restricted `DATABASE_URL` for Vercel.
5. `npm run db:create-admin`.

## Resend

Verify your sending domain, create an API key with "Sending access". Set `RESEND_API_KEY`, `EMAIL_FROM`
(e.g. `noreply@yourdomain`) and `EMAIL_FROM_NAME`.

## Vercel

1. Import the GitHub repository. Environment variables (Production): `DATABASE_URL` (from `db:app-login`),
   `CRON_SECRET` (`openssl rand -hex 32`), `RESEND_API_KEY`, `EMAIL_FROM`, `EMAIL_FROM_NAME`.
2. Staging (Preview, on a separate test database): add `ALLOW_TEST_SIGN_IN=1` to allow the test code there.
3. Before e-mail works on Production you may set `ALLOW_TEST_SIGN_IN_BEFORE_LAUNCH=1` to sign in with `123456`.
   **Delete it and redeploy before anyone else uses the site.**
4. Vercel Cron calls `/api/cron` once a day (vercel.json) and removes expired sign-in records.

## Design

The sign-in screen copies the DSA Global app's design: docs/sign-in-design.md has the colours, sizes, wording, flow
and how to recolour it for another brand. Screens use the colour names in app/globals.css (bg-brand, text-brand-text,
bg-surface…) and the components in components/ui.

## Adding modules

Put new tables in `db/schema.ts` (or a new schema file listed in drizzle.config.ts) inside their own `pgSchema`, add
the schema name to `db/lock-data-api.sql` and `schemaNames` in `db/index.ts`, then `npm run db:generate` and
`npm run db:migrate`. In each API route, start with `const user = await userFor(request)` (or `adminFor`) from
`lib/session.ts`, and end with `catch (e) { return apiError(e); }`.
