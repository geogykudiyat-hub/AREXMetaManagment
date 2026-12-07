# Plan: Institution setup, centers and staff, customers, value tiers for Meta

Status: all four phases built (7 Dec 2026). Not yet tried against a live Meta ad account. Decided so far (7 Dec 2026):

- The "Sold" step and the Customers page use **design B: two-step guided** (category tiles first, then amount; customers
  grouped by value tier with totals).
- Value-tier amounts are **not hard-coded**: an administrator sets them during setup.
- Categories come from the **institution setup**, not free text.

## Why this order

The Customers module needs three things that don't exist yet: a fixed category list, value tiers, and (for managers)
a center to scope by. So setup comes first, then centers and staff, then customers, then Meta.

| Phase | What | Depends on |
| ----- | ---- | ---------- |
| 1 | Institution setup: name, logo, contact details, categories, value tiers | — |
| 2 | Centers, and staff profiles with roles (admin, manager, sales) | 1 |
| 3 | Customers module: two-step Sold flow, customers list, purchase history | 1, 2 |
| 4 | Meta: value-tier customer lists, fed by hand-marked sales too | 3 |

Each phase starts with **three UI/UX options** (project rule 2) and is designed for phones of all sizes, tablets and
laptops (rule 3). Phase 3's design is already chosen (B).

## Phase 1 · Institution setup

**First-run wizard** at `/setup`, shown to the first administrator until it is finished; afterwards each step is
editable under Settings.

1. Institution: name, short name, phone, e-mail, address, GST number (optional).
2. Logo: normal and (optional) dark-mode version.
3. Categories: the list staff pick from when a sale is made (Frocks, Shoes, Toys…). Reorder, rename, hide; never
   delete one that sales already use (hide instead), so past purchases keep their meaning.
4. Value tiers: named tiers with a minimum spend each, e.g. High ≥ ₹X, Mid ≥ ₹Y, everything else Regular, and the
   window the spend is counted over (default 12 months). Any number of tiers, at least one.

**Data** (new Postgres schema `org`, added to `db/lock-data-api.sql` and `schemaNames`):

- `org.institution` — one row: name, short name, contact fields, `logo` and `logo_dark` (small WebP bytes),
  `logo_hash`, `tier_window_days`, `setup_done_at`, `version`.
- `org.categories` — id, name (unique, case-insensitive), position, active.
- `org.value_tiers` — id, label, min_value (whole rupees), position.

**Logo, egress-friendly:** resized in the browser to 256 px WebP (≤ 64 KB) before upload; the server checks the real
file type and size. Served from `/api/brand/logo?v=<hash>` with `Cache-Control: public, max-age=31536000, immutable`,
so each browser downloads it once per change. The static `public/brand` logo stays as the fallback for the sign-in
page before setup.

## Phase 2 · Centers and staff

- `org.centers` — id, name, code (short, e.g. KOC), city, address, phone, active.
- `accounts.users` gains: `center_id` (empty for administrators, who see every center), `phone`, `designation`,
  and `role` becomes `admin | manager | sales` (today's `member` becomes `sales`).

| Role | Sees | Can |
| ---- | ---- | --- |
| Administrator | Every center | Everything, including setup, staff and Meta |
| Manager | Their center | Enquiries and customers of the center, hand enquiries between its staff, its report with money figures |
| Sales | Their own enquiries and the customers they sold to | Work their call queue, mark sales |

- Enquiries get a `center_id`, filled from the owner's center when created and on hand-over; existing enquiries take
  their owner's center when centers are first set up.
- All scoping stays on the server in `lib/enquiries.ts` (center forced for managers, owner forced for sales), exactly
  as owner scoping works today: never taken from the browser.
- **Staff profiles:** an administrator (or a manager, for their own center, if you want that) adds a person with name,
  e-mail, phone, role, center. Until Resend e-mail is live, the admin sets a temporary password and the person must
  change it on first sign-in; once e-mail works, it becomes a "set your password" link.
- `/api/staff` keeps returning names only, cached 10 minutes; a second cached call returns centers and categories.

## Phase 3 · Customers (design B)

**Sold flow** (replaces the amount-only "Mark as sold" sheet in `components/enquiries/enquiry-detail.tsx`):

1. Step 1 of 2: category tiles from `org.categories`, one or more; the enquiry's own categories start ticked.
2. Step 2 of 2: amount in whole rupees, a live preview of the tier this customer will be in after this sale, then
   **Mark as sold**. Back keeps the choices.

**Data** (in the `enquiries` schema):

- `customers` — one per phone number: id, phone, name, center_id, first_bought_at, last_bought_at.
- `purchases` — id, customer_id, enquiry_id (unique, empty for a shop order), center_id, sold_by, value,
  categories, bought_at, source (`ENQUIRY` or `SHOP`).
- Marking sold, in the same database transaction as `enq_save`: create or update the customer, add the purchase.
  Reopening the enquiry removes that purchase. A customer's tier is their spend inside the tier window, worked out in
  SQL; a daily cron step refreshes it so old spend drops out.
- Existing WON enquiries are copied in once as purchases, with the enquiry's categories.

**Customers page** `/customers` (new "Customers" section in `components/app-shell.tsx`):

- Grouped by tier, each heading showing count and total spend; filter by center and category; search by name or
  phone; 50 at a time.
- Tap a customer: purchases with dates, categories and amounts, the enquiries they came from, call and WhatsApp.
- Phone: one column of rows. Tablet: two columns. Laptop: wide rows with spend, buys and last purchase.

## Phase 4 · Meta value tiers

- New list kind `TIER` (one per tier, optionally per category, e.g. "High value", "High value · Frocks").
- `enq_audience_people` reads `purchases` as well as `shop.orders`. This also fixes a gap today: **sales marked by
  hand never reach Meta's Buyers/Best lists**, because those read only shop orders.
- Only hashed phone numbers go to Meta, as now; do-not-contact and opted-out people are still left out.
- Later option: a value-based list (each person's spend sent with them) so Meta can build value-based lookalikes.

## Project rules, applied

- **Egress:** logo cached forever per version; lists paged at 50 with only the fields a row shows; tier totals
  added up in SQL, not in the browser; centers, categories and tiers fetched once and cached.
- **Three designs** before building phases 1, 2 and 4's screens.
- **All screen sizes:** every screen checked at 320, 375, 430 px, tablet 768/1024 and laptop 1280+.
- **API leaks:** center and owner scoping forced on the server; money and phone numbers only for roles allowed to see
  them; logo upload checked by content, not by name; no secret in a `NEXT_PUBLIC_` variable; a scan of the API
  responses for fields a role shouldn't get, before each phase ships.

## Answers (7 Dec 2026) and what they change

1. **Several institutions are possible.** `org.institutions` is a table, not one row; every center belongs to one
   institution, and logo, details and categories belong to the institution. Administrators belong to an
   institution and see only its centers.
2. **Managers add and remove sales staff** of their own center (not other managers or administrators).
3. **Staff can work at more than one center:** a `org.staff_centers` table (user, center, role at that center)
   replaces a single `center_id` on the user. A person working at two centers picks the center at the top of the app.
4. **Walk-in customers and bulk upload:**
   - "Add customer" (any staff, for their center): name, phone, categories, amount. Saved as a purchase with source
     `WALK_IN`, so it counts for tiers and Meta exactly like a sale from an enquiry.
   - "Upload customers" (managers and administrators, per center): Excel (.xlsx) or CSV with columns name, phone,
     category, amount, date (optional). Read in the browser (the Excel reader is loaded only on this screen),
     shown as a preview with each bad row marked (missing phone, unknown category, amount not a number, same phone
     twice), then sent 500 rows at a time. A downloadable template; up to 5,000 rows a file. Source `UPLOAD`.
5. **Tiers are set per center by its manager:** `org.value_tiers` gains `center_id`. Tiers move out of the
   institution wizard and into each center's settings; a new center starts with no tiers, and the manager is asked to
   set them before the first sale. A customer of two centers has a tier at each.
6. **No data to keep:** sample data is deleted, so no back-filling or moving existing enquiries.

## Open questions

None at the moment.

## Built so far (phases 1 and 2)

- Migration `0004_org` (schema `org`: institutions, categories, centers, staff_centers, value_tiers; users gain
  institution_id, phone, must_change_password, added_by). Applied to Supabase.
- `lib/org.ts` holds every rule; `/api/org` (read and change), `/api/org/logo` (logo, cached a year per version),
  `/api/session/password` (choose your own password), `/api/staff` now lists only the asker's institution.
- Settings → Setup (`/setup`): the checklist, with the centers beside it on a laptop and below it on a phone.
  Center page (`/setup/centers/<id>`): value tiers and staff, side by side on a laptop.
- New staff get a temporary password, shown once to whoever added them; until they choose their own, every API
  refuses them (403) and the app shows only the "Choose your password" screen.
- Administrators add centers and managers; managers add, remove and reset sales staff at their own centers.

Not yet: picking a center at the top of the app for people at several centers (comes with phase 3), center scoping
of enquiries (phase 3), a dark-mode logo, adding a second institution from the app, "set your password" e-mail links
(waiting on Resend).

## Built: phase 3 (customers)

- Migration `0005_sales` (schema `sales`: customers, one per phone per institution; purchases, each at one center with
  category ids, amount, source ENQUIRY / WALK_IN / UPLOAD). Applied to Supabase.
- Sold step is now two steps (`components/customers/sold-sheet.tsx`); the sale is written in the same database
  transaction as the enquiry, and reopening the enquiry removes it (`lib/enquiries.ts` → `lib/customers.ts`).
- Customers page (`/customers`): one center at a time (tiers belong to a center), grouped by tier with count and
  12-month total, search, category and tier filters, 50 at a time, customer sheet with purchases, call and WhatsApp.
- Add customer (walk-in) for anyone at the center; Upload (.xlsx or CSV, read in the browser, rows checked, sent 500
  at a time, uploading the same rows again adds nothing) for managers and administrators.
- Sales staff see only the customers they sold to; managers their centers; administrators every center.
- A category used by a sale can no longer be deleted in Setup, only hidden.

Not yet: Meta tier lists (phase 4), editing or deleting a single purchase, the 12-month window as a setting.

## Built: phase 4 (Meta value-tier lists, design C)

- Migration `0006_meta_lists` (sales.meta_lists, sales.meta_list_members). Applied to Supabase.
- Center page → Value tiers: type where each tier starts and see, as you type, how many of the center's buyers
  (last 12 months) fall in each; Meta needs about 100 people in a list. Administrators get a switch per tier and one
  for the value-based list (every buyer with their 12-month spend as LOOKALIKE_VALUE), and "Send now".
- `lib/meta-lists.ts` sends only the changes (hashed phones; spend for the value list), 10,000 per request, through
  the Graph API (META_GRAPH_VERSION, default v25.0) with the key saved in Meta ads → Setup. Runs when a switch is
  turned on, on "Send now", and every day from /api/cron. Do-not-contact and opted-out people are never sent and are
  removed if already in. Tier ids now stay the same when tiers are edited, so a list follows its tier.
- One Meta ad account (the "main" store) serves every institution for now.
