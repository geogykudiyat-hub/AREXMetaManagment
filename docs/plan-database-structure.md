# Database structure plan: one table per institution, one per center

Status: option A built 8 Dec 2026 in `db/migrations/0019_split_by_center.sql`, tested on a local copy. See
"What was built" at the end for where it differs from this plan.

## What you asked for

> Each institution is a table. Inside it, each center has its own table. Inside each center: enquiry data and
> customer data, later used for Meta ads. Nothing should pile up in one big table.

## How the data is stored today

| Area | Tables | How it is split |
|---|---|---|
| Sign-in, people | `accounts.users`, `sign_in.*` | Shared by everyone (small) |
| Institutions, centers | `org.institutions`, `org.centers`, `org.categories`, `org.value_tiers`, `org.staff_centers`, `org.days_off` | Shared (small: one row per center) |
| Enquiries | `enquiries.enquiries`, `enquiry_items`, `enquiry_events` | **One table for all institutions and centers**, filtered by `center_id` |
| Customers | `sales.customers` (one per phone per institution), `sales.purchases` (one per sale at a center) | **One table for everyone** |
| Meta | `sales.meta_lists`, `sales.meta_list_members`, `meta_ads.*` | One table for everyone |

The big, fast-growing tables are enquiries, enquiry items, enquiry events, purchases and Meta list members. These
are what we split.

## The three structures

### Option A: partitioned tables (recommended)

Postgres can store one table as many physical tables, called partitions. Each institution gets its own partition,
and inside it each center gets its own. This is exactly the tree you described, but the app still talks to one table
name. Postgres sends each read and write only to the right center's table.

```
enquiries.enquiries                      ← the app reads and writes here
├── enquiries.enq_i_<institution A>      ← institution A's table
│   ├── enquiries.enq_c_<center A1>      ← center A1's enquiries (the rows live here)
│   └── enquiries.enq_c_<center A2>
└── enquiries.enq_i_<institution B>
    └── enquiries.enq_c_<center B1>
```

- Opening Kochi's call queue reads only Kochi's table, however many other centers there are.
- Deleting an institution after its 30 days drops its tables in one step, instead of deleting rows one by one.
- Transferring an enquiry to another center moves the row into that center's table automatically.
- One set of migrations, one Drizzle schema, one set of security rules. Adding a center adds its tables.
- Reports across centers (admin home, "all centers") still work as one query.

### Option B: a database folder per institution, tables per center

Each institution gets its own schema (`inst_dhruva`), and each center its own named tables inside it
(`inst_dhruva.kochi_enquiries`, `inst_dhruva.kochi_customers`). This is the most literal version of the request.

- Every new center means creating tables while the app runs. Every later change (a new column) must be repeated
  on every center's tables, and one missed table breaks that center.
- The app can no longer use fixed table names: every query builds the table name from the center, which is where
  security mistakes creep in.
- "All centers" screens and Meta lists that span centers need one query per center, stitched together.
- The security lock (`db/lock-data-api.sql`) has to be re-run for every new institution.

### Option C: keep single tables, tune and archive

Keep today's tables. Add the missing per-center indexes, move closed enquiries older than 2 years into an archive
table, and add the Meta-ready people table described below.

- Cheapest to build, nothing changes for the app.
- Postgres handles millions of rows in one indexed table without slowing down, so at today's size this is enough.
- It does not give each center its own physical table, which is what you asked for.

**Recommendation: A.** It gives you the per-institution, per-center split for real, without the upkeep of B.

## Option A in detail

### Which tables are split

| Table | Split by | Why |
|---|---|---|
| `enquiries.enquiries` | institution → center | Every enquiry belongs to one center |
| `enquiries.enquiry_items` | institution → center | What each enquiry asked about; follows its enquiry |
| `enquiries.enquiry_events` | institution → center | The history of each enquiry; the fastest-growing table |
| `sales.purchases` | institution → center | Every sale is made at one center |
| `sales.customers` | institution | One person per phone per institution, whichever centers they buy at (as today) |
| `sales.center_customers` **new** | institution → center | The customer as one center sees them (below) |
| `audience.people` **new** | institution → center | The Meta-ready list of everyone a center knows (below) |
| `sales.meta_list_members` | institution → center | Who is in each Meta list now |

Not split, because they stay small: `accounts.*`, `sign_in.*`, `org.*`, `sales.meta_lists`, `meta_ads.*` settings.

### The full tree for one institution

```
institution: Dhruva Designs
│
├── customers              sales.customers_i_dhruva        one row per phone, institution-wide
│
├── center: Kochi
│   ├── enquiries          enquiries.enq_c_kochi           the call queue
│   ├── enquiry items      enquiries.items_c_kochi         products asked about
│   ├── enquiry history    enquiries.events_c_kochi        calls, outcomes, transfers
│   ├── purchases          sales.purchases_c_kochi         every sale
│   ├── center customers   sales.center_customers_c_kochi  spend, visits, tier, categories here
│   ├── Meta people        audience.people_c_kochi         hashed contacts ready for Meta
│   └── Meta list members  sales.list_members_c_kochi      who Meta holds per list
│
└── center: Calicut
    └── … the same seven tables
```

(Real partition names use the short ids, not the display names, so renaming a center changes nothing.)

### New table: center customers

The customer as one center sees them, kept up to date when a sale is added or removed. The Customers screen and
tiers read this instead of adding up purchases each time.

| Column | Meaning |
|---|---|
| institution_id, center_id, customer_id | Key |
| first_bought_at, last_bought_at | First and latest sale here |
| visits | Number of sales here |
| spend_12m | Spend here over the last 12 months (decides the tier) |
| tier_id | Their value tier at this center |
| categories | Categories they have bought here |

### New table: Meta people (the Meta-ready layer)

One row per person a center knows, whether they only enquired or also bought. Meta lists (tier, value, labels,
custom audiences) are built from this one table, so the Meta job never reads raw enquiries or phone numbers.

| Column | Meaning |
|---|---|
| institution_id, center_id, phone_hash | Key: the phone already scrambled the way Meta wants (SHA-256) |
| country_hash | Scrambled country, sent with the phone for better matching |
| enquired_at, last_enquiry_at | First and latest enquiry here |
| enquiry_status | Latest outcome: open, won, lost, unqualified, false, no reply |
| enquiry_categories | Categories they asked about |
| bought_at, last_bought_at, spend_12m | From center customers |
| bought_categories | Categories they bought |
| label | Meta audience label it qualifies for (high value, at risk, qualified lead …) |
| source | Ad, referred, social, other |
| opted_out | Do-not-contact or Meta opt-out: never sent to Meta |
| updated_at | So each Meta update sends only what changed |

It holds no names and no plain phone numbers, so it can be read by the Meta job without exposing contact details.

### Keys and links

- Each split table's primary key becomes `(institution_id, center_id, id)`. Ids stay globally unique.
- Enquiry items and events carry `institution_id` and `center_id` too, linked to their enquiry by all three, with
  "follow on update". Transferring an enquiry moves its items and history into the new center's tables with it.
- `center_id` on enquiries becomes required. Today it may be empty; old rows without one are given their
  institution's first center during the move (to be checked before running).
- Unique rules become per center: enquiry number per center (already), import fingerprint per center (already),
  request key and order id per center.
- The app must always say which center (and institution) it means when it looks a row up. It already knows this from
  the session, so this is mostly adding one condition to existing queries.

### Making tables for a new institution or center

The app's own database login may only read and write rows; it cannot make tables (this is part of the security
lock). So:

- A database function `org.make_center_tables(institution, center)`, owned by the database owner, creates that
  center's seven partitions, switches on row security on each, and grants the app read/write. The app may only call
  this function, not create tables itself.
- The institution wizard and "Add center" call it in the same step that saves the center.
- Each split table also has a catch-all partition, so a row can never be lost if a center's tables are missing.
  A daily check reports anything that lands there.
- Deleting a center or institution keeps its tables for the 30-day restore window, then drops them.

### Security (API-leak check)

- Every new partition has row security on and no access for Supabase's public API roles, the same as today's
  tables. `db/lock-data-api.sql` already covers every table in the listed schemas; `audience` is added to that list
  and to `db/index.ts`.
- The make-tables function checks its inputs against `org.centers`, so it cannot be used to create or touch
  anything else.
- Meta people holds only scrambled values, so even a mistake there exposes no phone numbers.

### Egress (data leaving the database)

Splitting tables makes the database do less work; it does not by itself reduce data sent. What reduces egress in
this plan:

- The Meta job reads only changed rows from Meta people (`updated_at` after its last run), hashes only.
- Customers and tiers read the ready-made center customers rows instead of every purchase.
- Lists keep selecting only the columns a screen shows, and stay paged as they are now.

### Build order

1. Required `center_id` on every enquiry; backfill old rows (checked first, on a copy).
2. Migration: create the split versions of enquiries, items, events and purchases; copy rows across; swap names;
   keep the old tables for one week, then drop.
3. `org.make_center_tables` function; call it from the institution wizard and Add center; make tables for every
   existing center.
4. Center customers table, filled from purchases and kept in step on every sale.
5. Meta people table, filled from enquiries and center customers; switch the Meta list job to read from it.
6. Update queries that look up by id alone to include institution and center.
7. Tidy leftovers from the first shop: `shop.*` and the old `enquiries.enquiry_audiences` tables, once nothing reads
   them.
8. Test with the three test profiles: call queue, transfer between centers, sale, Customers, Meta lists.

## What was built (8 Dec 2026)

Option A, as above, with these differences found while building:

- **No catch-all tables.** A center's tables are made by the database in the same step that saves the center (a
  trigger on `org.centers` runs `org.make_center_tables`), so a row can never arrive before its center's tables
  exist. A center also can't move to another institution.
- **Old tables are kept, not dropped.** The previous single tables are in the schema `retired`, closed to the app.
  A later migration removes them once the split has run in production for a while.
- **Items and history go through views.** `enquiries.enquiry_items` and `enquiries.enquiry_events` are now views
  over the split tables `enquiry_items_parts` and `enquiry_events_parts`, so the 15 or so database functions that
  write them keep working unchanged; each new row takes its institution and center from its enquiry.
- **Rules across all centers.** "One open enquiry per phone number" is kept by a small table of open phones only
  (`enquiries.open_phones`); unique enquiry ids are checked when an enquiry is registered.
- **Tier and Meta label are worked out when read, not stored.** Tiers change when a manager edits them, and a Meta
  label depends on each audience's period, so storing them would go stale.
- **What reads the new tables now:** the Customers screen, the Sold step's spend, the tier spread on Meta Ads, and
  the value and tier lists in Meta (from `audience.people`). Labelled and custom audiences still read enquiries and
  purchases directly (they need any period and category), now from the one center's tables only.
- **Daily job:** `sales.refresh_spend_12m()` runs from `/api/cron` before the Meta lists update.
