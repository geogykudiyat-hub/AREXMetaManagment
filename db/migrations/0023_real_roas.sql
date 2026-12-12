-- Real ROAS (12 Dec 2026; docs/plan-real-roas.md): which campaign, and which ad when known, an Ad enquiry came from, and
-- the profit margin of each ad account (its break-even ROAS is 1 / margin). Only adds.
-- The names are kept as they were, so they stay readable after an ad is deleted or the center's ad account changes.
alter table enquiries.enquiries
  add column if not exists ad_campaign_id text,
  add column if not exists ad_campaign_name text,
  add column if not exists ad_id text,
  add column if not exists ad_name text;--> statement-breakpoint
create index if not exists enquiries_ad_campaign_idx on enquiries.enquiries (ad_campaign_id, created_at) where ad_campaign_id is not null;--> statement-breakpoint
alter table meta_ads.meta_ad_stores
  add column if not exists margin_percent numeric(5, 2) check (margin_percent > 0 and margin_percent <= 100);
