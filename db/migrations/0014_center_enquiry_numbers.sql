-- Enquiry numbers count from 1 at each center (8 Dec 2026): ENQ0001 at Calicut and ENQ0001 at Kochi are two enquiries.
-- One counter per center; '' counts the few enquiries that have no center (registered before there were any).
create table if not exists enquiries.center_counters (
  center_key text primary key,
  next_no integer not null default 1
);--> statement-breakpoint

-- The next number at a center, taken under the counter row's lock: two people registering at once take turns.
create or replace function enquiries.enq_next_no(p_center text) returns integer language plpgsql as $$
declare v_no integer;
begin
  insert into enquiries.center_counters (center_key) values (coalesce(p_center, '')) on conflict (center_key) do nothing;
  update enquiries.center_counters set next_no = next_no + 1 where center_key = coalesce(p_center, '') returning next_no - 1 into v_no;
  return v_no;
end $$;
--> statement-breakpoint

-- Numbered again, center by center, in the order they were registered; the history keeps the old number.
alter table enquiries.enquiries drop constraint if exists enquiries_no_key;--> statement-breakpoint
with renumbered as (
  select id, no old_no, row_number() over (partition by coalesce(center_id, '') order by no)::int new_no from enquiries.enquiries
), changed as (
  update enquiries.enquiries e set no = r.new_no from renumbered r where e.id = r.id and r.old_no <> r.new_no returning e.id, r.old_no
)
insert into enquiries.enquiry_events (enquiry_id, actor_id, action, detail)
select id, null, 'Number changed', 'Was ENQ' || lpad(old_no::text, greatest(4, length(old_no::text)), '0') || ' (numbers now count from 1 at each center)' from changed;--> statement-breakpoint
-- Unique within a center. Enquiries with no center are told apart by the '' counter.
create unique index if not exists enquiries_center_no_idx on enquiries.enquiries (center_id, no);--> statement-breakpoint
insert into enquiries.center_counters (center_key, next_no)
select coalesce(center_id, ''), max(no) + 1 from enquiries.enquiries group by coalesce(center_id, '')
on conflict (center_key) do update set next_no = greatest(enquiries.center_counters.next_no, excluded.next_no);--> statement-breakpoint

-- As in 0001, but the number comes from the enquiry's center.
create or replace function enquiries.enq_create(p jsonb) returns jsonb language plpgsql as $$
declare
  v enquiries.enquiries;
  v_no integer;
  v_row jsonb := p->'row';
begin
  -- Two people registering the same phone at once take turns, and a refused one uses no number.
  perform 1 from enquiries.enquiry_settings where id = 1 for update;
  select * into v from enquiries.enquiries where request_key = v_row->>'request_key';
  if found then return jsonb_build_object('id', v.id, 'no', v.no, 'repeated', true); end if;
  if coalesce(v_row->>'status', 'OPEN') = 'OPEN' then
    select * into v from enquiries.enquiries where phone = v_row->>'phone' and status = 'OPEN';
    if found then return jsonb_build_object('taken', true, 'id', v.id, 'no', v.no, 'owner', v.owner_id); end if;
  end if;
  v_no := enquiries.enq_next_no(v_row->>'center_id');
  -- What somebody asked about their own number follows the number.
  v_row := v_row || jsonb_build_object(
    'dnc', exists (select 1 from enquiries.enquiries where phone = v_row->>'phone' and dnc) or coalesce((v_row->>'dnc')::boolean, false),
    'meta_out', exists (select 1 from enquiries.enquiries where phone = v_row->>'phone' and (meta_out or dnc)) or coalesce((v_row->>'meta_out')::boolean, false)
      or exists (select 1 from enquiries.meta_ad_opt_outs where phone_key = v_row->>'phone'));
  insert into enquiries.enquiries
  select (jsonb_populate_record(null::enquiries.enquiries, jsonb_build_object(
      'created_at', now(), 'updated_at', now(), 'assigned_at', now(), 'version', 1, 'name', '', 'categories', '[]'::jsonb, 'stage', 1, 'status', 'OPEN',
      'track', 'new', 'cycle_at', now(), 'tries', '[]'::jsonb, 'replies', 0, 'review', false, 'ask_loss', false, 'dnc', false, 'meta_out', false, 'alerted', '{}'::jsonb)
    || v_row || jsonb_build_object('no', v_no))).*;
  perform enquiries.enq_replace_items(v_row->>'id', coalesce(p->'items', '[]'::jsonb));
  insert into enquiries.enquiry_events (enquiry_id, actor_id, action, detail)
  select v_row->>'id', p->>'actor', x->>0, coalesce(x->>1, '') from jsonb_array_elements(p->'events') x;
  perform enquiries.enq_touch(array[v_row->>'owner_id']);
  return jsonb_build_object('id', v_row->>'id', 'no', v_no);
exception when unique_violation then
  return jsonb_build_object('taken', true);
end $$;
