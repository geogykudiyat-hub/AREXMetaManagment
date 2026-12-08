-- Call hours and days off (8 Dec 2026, design option A). Each center sets the days it takes calls (0 Sunday … 6
-- Saturday, India time) and its parts of the day (minutes from midnight); the defaults are the hours every center
-- used until now: Monday to Saturday, Morning 9–12, Afternoon 12–3, Evening 3–6.
alter table org.centers add column if not exists call_days smallint[] not null default '{1,2,3,4,5,6}';--> statement-breakpoint
alter table org.centers add column if not exists call_windows jsonb not null default '[{"name":"Morning","from":540,"to":720},{"name":"Afternoon","from":720,"to":900},{"name":"Evening","from":900,"to":1080}]';--> statement-breakpoint

-- A day off: the whole center closed (user_id null) or one person away. Saving one moves the calls due on those days
-- to the next open day (lib/days-off.ts); `moved` is how many were moved. At most 60 days at a time.
create table if not exists org.days_off (
  id text primary key,
  center_id text not null references org.centers (id) on delete cascade,
  user_id integer references accounts.users (id) on delete cascade,
  from_date date not null,
  to_date date not null,
  reason text not null default '',
  moved integer not null default 0,
  created_by integer,
  created_at text not null,
  constraint ck_days_off_range check (to_date >= from_date and to_date - from_date <= 60)
);--> statement-breakpoint
create index if not exists idx_days_off_center on org.days_off (center_id, to_date);--> statement-breakpoint
create index if not exists idx_days_off_user on org.days_off (user_id, to_date) where user_id is not null;
