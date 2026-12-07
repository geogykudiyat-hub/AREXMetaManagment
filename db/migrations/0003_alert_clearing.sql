-- Clearing alerts: each person can clear an alert from the bell, on every device at once.
-- A cleared alert comes back only if something new happens to that enquiry (handed over, due time moved, back in stock,
-- asked about again, marked for review, reopened). Nothing here deletes enquiry data. Safe to run more than once.

create table if not exists enquiries.alert_dismissals (
  staff_id text not null,
  kind text not null check (kind in ('loss', 'new', 'uncalled', 'stock', 'assigned', 'ready', 'review')),
  enquiry_id text not null references enquiries.enquiries (id) on delete cascade,
  cleared_at timestamptz not null default now(),
  primary key (staff_id, kind, enquiry_id)
);
create index if not exists alert_dismissals_enquiry_idx on enquiries.alert_dismissals (enquiry_id);

-- Something new about an enquiry brings its cleared alerts back; a closed enquiry needs none kept.
create or replace function enquiries.enq_alerts_reset() returns trigger language plpgsql as $$
begin
  if new.owner_id is distinct from old.owner_id or new.due_at is distinct from old.due_at
    or new.stock_back_at is distinct from old.stock_back_at or (new.ask_loss and not old.ask_loss)
    or (new.review and not old.review) or new.status is distinct from old.status then
    delete from enquiries.alert_dismissals where enquiry_id = new.id;
  end if;
  return new;
end $$;
drop trigger if exists enquiries_alerts_reset on enquiries.enquiries;
create trigger enquiries_alerts_reset after update on enquiries.enquiries for each row execute function enquiries.enq_alerts_reset();

-- { me, items: [[kind, enquiry id], ...] } -> { cleared }. At most 50 at a time; unknown kinds and enquiries are skipped.
create or replace function enquiries.enq_alert_clear(p jsonb) returns jsonb language sql as $$
  with wanted as (
    select x->>0 kind, x->>1 enquiry_id from jsonb_array_elements(case when jsonb_typeof(p->'items') = 'array' then p->'items' else '[]'::jsonb end) x limit 50),
  added as (
    insert into enquiries.alert_dismissals (staff_id, kind, enquiry_id)
    select p->>'me', w.kind, w.enquiry_id from wanted w
    where w.kind in ('loss', 'new', 'uncalled', 'stock', 'assigned', 'ready', 'review') and exists (select 1 from enquiries.enquiries e where e.id = w.enquiry_id)
    on conflict do nothing returning 1)
  select jsonb_build_object('cleared', (select count(*) from added));
$$;

-- As in 0001, but leaves out the alerts this person has cleared.
create or replace function enquiries.enq_pulse(p jsonb) returns jsonb language plpgsql stable as $$
declare
  v_owner text := p->>'owner';
  v_me text := p->>'me';
  v_now timestamptz := (p->>'now')::timestamptz;
  v_rev text;
begin
  select coalesce((select rev from enquiries.enquiry_revisions where staff_id = coalesce(v_owner, '*')), 0)::text || '.' || (p->>'slot') into v_rev;
  if v_rev = p->>'rev' then return jsonb_build_object('same', true); end if;
  return (
    select jsonb_build_object('rev', v_rev,
      'todo', count(*) filter (where e.status = 'OPEN' and not e.dnc and (e.ask_loss or e.stock_back_at is not null or e.due_at < (p->>'today_end')::timestamptz)),
      'mine', count(*) filter (where e.status = 'OPEN' and not e.dnc and e.owner_id = v_me and (e.ask_loss or e.stock_back_at is not null or e.due_at < (p->>'today_end')::timestamptz)),
      'over', count(*) filter (where e.status = 'OPEN' and not e.dnc and e.due_end <= v_now),
      'open', count(*) filter (where e.status = 'OPEN'),
      'wait', count(*) filter (where e.status = 'OPEN' and e.label = 'waiting'),
      'won', count(*) filter (where e.status = 'WON' and e.won_at >= (p->>'week')::timestamptz))
    from enquiries.enquiries e
    where (v_owner is null or e.owner_id = v_owner) and (e.status = 'OPEN' or (e.status = 'WON' and e.won_at >= (p->>'week')::timestamptz))
  ) || jsonb_build_object('contacts', (select count(*) from enquiries.enquiries c where c.owner_id = v_me and c.contact_saved_at is null and c.status in ('OPEN', 'WON') and c.phone not like 'removed:%')) || jsonb_build_object('alerts', coalesce((
    select jsonb_agg(jsonb_build_array(a.kind, a.no, a.owner_id, a.id) order by a.rank, a.no) from (
      select x.kind, x.rank, e.no, e.owner_id, e.id from enquiries.enquiries e
      cross join lateral (
        select 'loss' kind, 1 rank where e.ask_loss and e.owner_id = v_me
        union all select 'new', 2 where e.track = 'new' and e.first_contact_at is null and e.due_at <= v_now - interval '10 minutes' and e.owner_id = v_me
        union all select 'uncalled', 3 where v_owner is null and e.owner_id <> v_me and e.track = 'new' and e.first_contact_at is null and e.due_at <= v_now - interval '30 minutes'
        union all select 'stock', 4 where e.stock_back_at is not null and e.owner_id = v_me
        union all select 'assigned', 5 where e.owner_id = v_me and e.assigned_by is not null and e.assigned_by <> v_me and e.assigned_at > v_now - interval '1 day' and e.first_contact_at is null
        union all select 'ready', 6 where v_owner is null and e.owner_id <> v_me and e.track = 'ready' and e.due_end <= v_now - interval '1 day'
        union all select 'review', 7 where v_owner is null and e.review
      ) x
      where e.status = 'OPEN' and not e.dnc and (v_owner is null or e.owner_id = v_owner)
        and not exists (select 1 from enquiries.alert_dismissals d where d.staff_id = v_me and d.kind = x.kind and d.enquiry_id = e.id)
      order by x.rank, e.no limit 12) a), '[]'::jsonb));
end $$;
