-- Administrators above institutions, and Meta ad accounts that centers link to (some share one, some have their own).
-- Nothing here deletes data that is in use. Safe to run more than once.

-- Administrators belong to no institution: they see and manage every one.
update accounts.users set institution_id = null where role = 'admin';

-- Each row of meta_ad_stores is now one Meta connection (ad account, dataset, key, customer audience). store_id is a uuid.
alter table meta_ads.meta_ad_stores add column if not exists name text not null default '';
alter table meta_ads.meta_ad_stores add column if not exists created_at timestamptz not null default now();
alter table meta_ads.meta_ad_stores add column if not exists sender_ran_at timestamptz;
alter table meta_ads.meta_ad_stores add column if not exists lookalike_tried_at timestamptz;
alter table meta_ads.meta_ad_stores add column if not exists lookalike_note text;
alter table meta_ads.meta_ad_stores alter column audience_name set default '';

-- The old single 'main' row is kept only if it was ever filled in.
delete from meta_ads.meta_ad_stores s where s.store_id = 'main' and s.ad_account_id is null and s.offline_key_cipher is null
  and not exists (select 1 from meta_ads.meta_ad_results r where r.store_id = s.store_id);
update meta_ads.meta_ad_stores set name = 'Main ad account' where store_id = 'main' and name = '';

-- Which ad account each center sends to. A center has at most one; an account may serve several centers.
create table if not exists meta_ads.center_accounts (
  center_id text primary key references org.centers (id) on delete cascade,
  store_id text not null references meta_ads.meta_ad_stores (store_id) on delete cascade,
  linked_by integer,
  linked_at timestamptz not null default now()
);
create index if not exists center_accounts_store_idx on meta_ads.center_accounts (store_id);

-- Each result remembers the center its sale was made at, so a manager sees only their centers' results.
alter table meta_ads.meta_ad_results add column if not exists center_id text references org.centers (id) on delete set null;
create index if not exists meta_ad_results_center_idx on meta_ads.meta_ad_results (center_id, occurred_at desc);

-- Every change to Meta settings, sending and the audience.
create table if not exists meta_ads.meta_ad_audit (
  id bigserial primary key,
  store_id text,
  actor integer,
  action text not null,
  detail jsonb not null default '{}'::jsonb,
  at timestamptz not null default now()
);
create index if not exists meta_ad_audit_store_idx on meta_ads.meta_ad_audit (store_id, at desc);

-- Meta's per-advert figures, kept 10 minutes so every visitor and server shares one copy instead of asking Meta again.
create table if not exists meta_ads.meta_ad_insights (
  store_id text not null references meta_ads.meta_ad_stores (store_id) on delete cascade,
  days integer not null,
  fetched_at timestamptz not null default now(),
  body jsonb not null,
  primary key (store_id, days)
);
