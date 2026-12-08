-- Custom audiences (8 Dec 2026, Meta Ads → Audience, design option A): a list with no Meta label, made of the
-- enquiries ticked when it was made (spam, wrong number, unreachable, invalid number, not qualified, lost for a reason),
-- meant to be excluded from adverts in Ads Manager.
alter table sales.meta_lists add column if not exists sources text[];--> statement-breakpoint
alter table sales.meta_lists drop constraint if exists ck_meta_lists_kind;--> statement-breakpoint
alter table sales.meta_lists add constraint ck_meta_lists_kind check (kind in ('TIER', 'VALUE', 'LABEL', 'CUSTOM'));--> statement-breakpoint
alter table sales.meta_lists add constraint ck_meta_lists_custom check (kind <> 'CUSTOM' or (
  cardinality(sources) between 1 and 20 and scope in ('ALL', 'CATEGORY') and days between 30 and 1095 and name is not null));
