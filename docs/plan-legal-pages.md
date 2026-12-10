# Plan: Privacy policy, Terms of service and Security pages

Status: option A built 10 Dec 2026, not committed. Written 10 Dec 2026.

## What was built

- `/privacy`, `/terms`, `/security`: static pages (`app/(legal)`), shared layout in `components/legal/legal-page.tsx`.
- Sign-in footer links (`legalPages` in `lib/site.ts`).
- Laptop: small links under Sign out in the sidebar. Phone and tablet: initials button in the header opens a Profile
  sheet (name, e-mail, role, the three pages, Sign out) — `components/profile-menu.tsx`. It replaced the phone header's
  Sign out icon.
- `/security.txt` and `/.well-known/security.txt` (rewrite in `next.config.ts`).
- Business name, contact e-mail, grievance officer and courts are in `legalDetails` (`lib/site.ts`). Until filled,
  they show as highlighted [placeholders] and each page shows a Draft notice.

## What you asked for

Three pages — **Privacy policy**, **Terms of service**, **Security** — linked from the **sign-in page** and from
the **profile** (the signed-in person's own area).

## What the app has today

- **Sign-in** (`components/sign-in-screen.tsx`) already draws a footer under the card from `legalPages` in
  `lib/site.ts`. The list is empty, so nothing shows. Adding the three links there turns the footer on.
- **No profile page yet.** Each person's "profile" today is their name and Sign out at the bottom of the laptop
  sidebar, a Sign out icon on the tablet rail, and a Sign out icon in the phone header (`components/app-shell.tsx`).
- **Every page under `app/(staff)` needs sign-in.** The legal pages must open for people who are not signed in,
  so they go in their own route group outside it.
- `X-Robots-Tag: noindex` is set on every page (`next.config.ts`). Fine for these pages too unless Meta's app
  review needs a public privacy URL that search engines can see — it doesn't; it only needs the URL to open.

## What the pages will say (from what the app actually does)

| Topic | Fact in the code |
|---|---|
| Who uses it | Staff only: administrators, managers, sales. Customers never sign in. |
| Staff data | Name, e-mail, phone, password (stored hashed), sign-in codes, trusted-device token (hashed). |
| Customer and enquiry data | Name, phone, what they want, calls and outcomes, purchases, notes — entered by staff. |
| Where it is stored | Supabase, Mumbai (ap-south-1). App served from Vercel, Mumbai (bom1). |
| E-mail | Resend sends 6-digit sign-in codes. |
| Meta (Facebook) | Purchases sent by Conversions API as a **SHA-256-scrambled phone + scrambled country, time, amount** only. Customer audiences are scrambled phones only. Opt-outs and do-not-call people are never sent. Meta tokens are encrypted at rest. |
| Cookies | Two only, both strictly necessary, `HttpOnly; SameSite=Strict; Secure`: the session cookie and the trusted-device cookie (30 days). No analytics, no ad trackers. |
| Retention | Failed sign-in attempts deleted after 1 day; expired trusted devices removed; deleted centers purged after 30 days. |
| Security controls | E-mail code on new devices, password + address lockouts, sessions expire, strict Content-Security-Policy, no framing, HSTS, data split per institution and center, audit log of admin actions. |

**Laws to cover:** India's Digital Personal Data Protection Act 2023 (the app and data are in India) —
purpose, consent, rights to access/correct/erase, a grievance contact, breach notice. I'm not a lawyer: the
text will be a solid draft built from the facts above, and a lawyer should read it before you rely on it.

## Three design options

### Option A — Plain document pages (recommended)

- Footer links under the sign-in card: `Privacy · Terms · Security`.
- Each page: AREX logo top left, title, "Last updated" date, a short table of contents (sticky beside the text on
  laptop, a folded "On this page" list on phone and tablet), readable column (~70 characters), Back link.
- Profile: a small **Legal** group of three links under the name in the laptop sidebar; on tablet and phone, a
  new **profile button** (initials circle) in the header opens a sheet: name, e-mail, role, the three links,
  Sign out. That sheet also gives the app a proper profile place for later.
- Opens in the same tab from inside the app (with a Back that returns), new tab from sign-in so the half-filled
  form isn't lost.

### Option B — One "Legal & security" page with tabs

- One route `/legal` with three tabs (Privacy | Terms | Security); each tab is its own URL
  (`/legal/privacy` …) so links still point at one page.
- Sign-in footer: a single link "Privacy, terms & security".
- Profile: one row "Legal & security" in the sidebar / profile sheet.
- Fewer links on screen; slightly harder to hand Meta a single privacy URL (still works with `/legal/privacy`).

### Option C — Read in a sheet, no page change

- Links open the text in a side panel on laptop and a full-height bottom sheet on phone/tablet, over the
  current screen — nobody leaves sign-in or loses their place in the app.
- Still backed by real pages at `/privacy`, `/terms`, `/security` for sharing and for Meta's app settings.
- Most polished, but two ways to show the same text to keep in step, and long legal text in a sheet scrolls
  less comfortably on small phones.

## How it will be built (whichever option)

1. **Routes:** `app/(legal)/layout.tsx` (no session check, no AppShell) and `privacy/page.tsx`,
   `terms/page.tsx`, `security/page.tsx`. Text kept in one file per page as plain JSX.
2. **Egress:** pages are fully static (`export const dynamic = "force-static"`), server components with **no
   client JavaScript, no API calls, no images beyond the logo already cached**. Served from Vercel's cache, so they
   cost close to nothing. The Next.js `Link` prefetch is turned off for these links so the app doesn't fetch three
   pages nobody opened.
3. **Sign-in:** fill `legalPages` in `lib/site.ts`; the existing footer appears.
4. **Profile:** per the chosen option (sidebar group + header profile button and sheet for A).
5. **Phones of all sizes, tablet, laptop:** checked at 320, 375, 430, 768, 1024 and 1440 px wide, including the
   iPhone safe areas and the installed (PWA) app.
6. **API leak check:** the pages are static text; confirm the build output has no server env values, and the
   pages make zero `/api` requests (network panel).
7. **`/security.txt`:** add `public/.well-known/security.txt` with the security contact and an expiry date, the
   standard place researchers look.

## What I need from you before writing the text

1. **Legal name of the business** that runs AREX (the company or person who is responsible for the data).
2. **Contact e-mail** for privacy and security reports (e.g. privacy@… / security@…).
3. **Grievance officer** name (DPDP asks for one person customers and staff can complain to).
4. **Courts / city** for the Terms (e.g. courts of Kochi, Kerala).
5. **Which design option**: A, B or C.
