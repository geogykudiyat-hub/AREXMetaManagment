-- Labelled audiences (8 Dec 2026, Meta Ads → Audience, design option A). A list can now carry one of Meta's audience
-- labels (High value customers, At risk, Qualified leads…) and hold the people who bought, or enquired, in one category
-- of the center or in all of them, over the last N days. It may also ask for a 1% Lookalike once Meta holds 100 people.
alter table sales.meta_lists add column if not exists label text;--> statement-breakpoint
alter table sales.meta_lists add column if not exists scope text;--> statement-breakpoint
alter table sales.meta_lists add column if not exists category_id text references org.categories (id) on delete set null;--> statement-breakpoint
alter table sales.meta_lists add column if not exists days integer;--> statement-breakpoint
alter table sales.meta_lists add column if not exists name text;--> statement-breakpoint
alter table sales.meta_lists add column if not exists lookalike boolean not null default false;--> statement-breakpoint
alter table sales.meta_lists add column if not exists lookalike_id text;--> statement-breakpoint
alter table sales.meta_lists add column if not exists lookalike_note text;--> statement-breakpoint
alter table sales.meta_lists drop constraint if exists ck_meta_lists_kind;--> statement-breakpoint
alter table sales.meta_lists add constraint ck_meta_lists_kind check (kind in ('TIER', 'VALUE', 'LABEL'));--> statement-breakpoint
alter table sales.meta_lists add constraint ck_meta_lists_label check (kind <> 'LABEL' or (
  label in ('HIGH_VALUE_CUSTOMERS', 'LOW_VALUE_CUSTOMERS', 'AT_RISK', 'DISENGAGED', 'GENERAL_CUSTOMERS', 'QUALIFIED_LEADS', 'DISQUALIFIED_LEADS', 'ENGAGED_USERS')
  and scope in ('ALL', 'CATEGORY') and days between 30 and 1095 and name is not null));--> statement-breakpoint
create index if not exists idx_meta_lists_center on sales.meta_lists (center_id);--> statement-breakpoint
-- The same audience can't be made twice (a category's own, or the all-categories one).
create unique index if not exists uq_meta_lists_label_category on sales.meta_lists (center_id, label, category_id, days) where kind = 'LABEL' and scope = 'CATEGORY' and category_id is not null;--> statement-breakpoint
create unique index if not exists uq_meta_lists_label_all on sales.meta_lists (center_id, label, days) where kind = 'LABEL' and scope = 'ALL';
