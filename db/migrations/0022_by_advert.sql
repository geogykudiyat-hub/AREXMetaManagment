-- By Advert (12 Dec 2026, design option C; docs/plan-by-advert.md): campaigns > ad sets > ads, figures kept per day so
-- any dates can be added up without asking Meta again, and the tax rate for the spend and GST breakdown.
-- Only adds. meta_ads.meta_ad_insights is no longer used; it stays until a later migration.
alter table meta_ads.meta_ad_stores
  add column if not exists currency text,
  add column if not exists timezone text,
  add column if not exists items_read_at timestamptz,
  add column if not exists account_read_at timestamptz,
  -- Meta refused or didn't answer: it isn't asked again for a minute.
  add column if not exists adverts_failed_at timestamptz,
  add column if not exists adverts_problem text,
  -- The tax rate added to ad spend, and whether Meta's spend already includes it.
  add column if not exists tax_percent numeric(5, 2) not null default 18 check (tax_percent between 0 and 50),
  add column if not exists tax_included boolean not null default false,
  -- Accounts on Meta's monthly invoicing: the rate worked out from the latest invoice, used while tax_from_invoice is on.
  add column if not exists tax_from_invoice boolean not null default true,
  add column if not exists invoice_tax_percent numeric(5, 2),
  add column if not exists invoice_date date;--> statement-breakpoint

create table if not exists meta_ads.ad_items (
  store_id text not null references meta_ads.meta_ad_stores (store_id) on delete cascade,
  id text not null,
  kind text not null check (kind in ('campaign', 'adset', 'ad')),
  parent_id text,
  name text not null default '',
  -- Meta's effective_status; GONE when Meta no longer lists it (deleted or archived).
  status text not null default 'GONE',
  objective text,
  -- The budget is set here (on the campaign, or on each ad set).
  budget boolean not null default false,
  -- The result an administrator chose to judge a campaign on; null follows its objective.
  goal text check (goal in ('purchases', 'leads', 'chats', 'clicks')),
  primary key (store_id, id)
);--> statement-breakpoint
create index if not exists ad_items_id_idx on meta_ads.ad_items (id);--> statement-breakpoint

create table if not exists meta_ads.ad_days (
  store_id text not null references meta_ads.meta_ad_stores (store_id) on delete cascade,
  day date not null,
  ad_id text not null,
  adset_id text not null,
  campaign_id text not null,
  spend numeric(14, 2) not null default 0,
  impressions bigint not null default 0,
  clicks integer not null default 0,
  chats integer not null default 0,
  leads integer not null default 0,
  purchases integer not null default 0,
  value numeric(14, 2) not null default 0,
  primary key (store_id, day, ad_id)
);--> statement-breakpoint

-- Which days have been read from Meta (a day with no row in ad_days may simply have had no adverts).
create table if not exists meta_ads.ad_days_read (
  store_id text not null references meta_ads.meta_ad_stores (store_id) on delete cascade,
  day date not null,
  read_at timestamptz not null default now(),
  primary key (store_id, day)
);
