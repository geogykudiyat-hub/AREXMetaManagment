-- Custom audiences from enquiry and customer ticks (8 Dec 2026, design option A): up to 40 ticks, and an optional Meta
-- label when the list is for targeting (none when it is for excluding).
alter table sales.meta_lists drop constraint if exists ck_meta_lists_custom;--> statement-breakpoint
alter table sales.meta_lists add constraint ck_meta_lists_custom check (kind <> 'CUSTOM' or (
  cardinality(sources) between 1 and 40 and scope in ('ALL', 'CATEGORY') and days between 30 and 1095 and name is not null
  and (label is null or label in ('HIGH_VALUE_CUSTOMERS', 'LOW_VALUE_CUSTOMERS', 'AT_RISK', 'DISENGAGED', 'GENERAL_CUSTOMERS', 'QUALIFIED_LEADS', 'DISQUALIFIED_LEADS', 'ENGAGED_USERS'))));
