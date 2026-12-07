-- Meta Ads: tells the shop's Meta ad account which orders came from its adverts, and keeps a
-- customer list in Meta that a Lookalike is built from. Adapted from the shop's SQL:
--   * The tables live in their own schema, meta_ads, like every other module here.
--   * The opt-out list stays at enquiries.meta_ad_opt_outs (the enquiries functions use it)
--     and is brought up to the new definition: opted_out_at, store_id, the source_kind check.
--   * RLS and grants are set by db/lock-data-api.sql, run after this migration.
-- Nothing here deletes data. Safe to run more than once.

create schema if not exists meta_ads;

-- One row per ad account; the shop has one, 'main'.
create table if not exists meta_ads.meta_ad_stores (
  store_id text primary key,
  send_enabled boolean not null default false,
  -- Only orders confirmed after this moment are sent; reset each time sending is switched on.
  enabled_at timestamptz,
  ad_account_id text,
  offline_dataset_id text,
  -- AES-GCM, keyed from META_ADS_SECRET. Never sent to a browser or written to a backup.
  offline_key_cipher text,
  offline_key_saved_at timestamptz,
  audience_enabled boolean not null default false,
  audience_name text not null default 'Dhruva Designs customers',
  audience_who text not null default 'ALL' check (audience_who in ('ALL', 'ADS')),
  audience_id text,
  lookalike_id text,
  audience_synced_at timestamptz,
  audience_attempted_at timestamptz,
  audience_failed boolean not null default false,
  audience_count integer not null default 0,
  audience_added integer not null default 0,
  audience_removed integer not null default 0,
  audience_note text,
  audience_claimed_at timestamptz,
  updated_by text,
  updated_at timestamptz not null default now()
);

-- One row per order sent (or to be sent) to Meta as a Purchase. `id` is also Meta's event_id,
-- so Meta drops a repeat. Holds the scrambled phone, never the number.
create table if not exists meta_ads.meta_ad_results (
  id uuid primary key,
  order_id text not null,
  order_no text not null default '',
  store_id text references meta_ads.meta_ad_stores (store_id) on delete restrict,
  stage text not null check (stage in ('first_order', 'repeat_order')),
  source_key text not null unique,
  value_minor bigint not null default 0,
  currency text not null default 'INR',
  occurred_at timestamptz not null,
  phone_hash text not null,
  country_hash text,
  status text not null default 'waiting' check (status in ('waiting', 'held', 'sent', 'refused', 'unconfirmed')),
  attempts integer not null default 0,
  claimed_at timestamptz,
  note text,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists meta_ad_results_status_created_idx on meta_ads.meta_ad_results (status, created_at);
create index if not exists meta_ad_results_order_idx on meta_ads.meta_ad_results (order_id);
create index if not exists meta_ad_results_store_occurred_idx on meta_ads.meta_ad_results (store_id, occurred_at desc);
create index if not exists meta_ad_results_phone_idx on meta_ads.meta_ad_results (phone_hash);

-- Who is in the customer list in Meta now, so each update sends only the changes.
create table if not exists meta_ads.meta_ad_audience_members (
  store_id text not null references meta_ads.meta_ad_stores (store_id) on delete cascade,
  list text not null,
  phone_hash text not null,
  added_at timestamptz not null default now(),
  primary key (store_id, list, phone_hash)
);

insert into meta_ads.meta_ad_stores (store_id) values ('main') on conflict (store_id) do nothing;

-- People who asked to be kept out: bring the existing list up to the shop's definition.
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'enquiries' and table_name = 'meta_ad_opt_outs' and column_name = 'created_at') then
    alter table enquiries.meta_ad_opt_outs rename column created_at to opted_out_at;
  end if;
  if not exists (select 1 from pg_constraint
                 where conname = 'meta_ad_opt_outs_source_kind_check' and conrelid = 'enquiries.meta_ad_opt_outs'::regclass) then
    alter table enquiries.meta_ad_opt_outs
      add constraint meta_ad_opt_outs_source_kind_check check (source_kind in ('lead', 'customer'));
  end if;
end $$;

alter table enquiries.meta_ad_opt_outs
  alter column source_kind set default 'customer',
  alter column opted_out_at set default now(),
  alter column opted_out_at set not null,
  add column if not exists store_id text references meta_ads.meta_ad_stores (store_id) on delete set null;
