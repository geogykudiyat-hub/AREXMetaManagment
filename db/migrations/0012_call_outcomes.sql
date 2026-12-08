-- Call outcomes (8 Dec 2026, design option A): enquiries are labelled Hot lead, Related lead or Just enquiry by a
-- connected call; an enquiry with no label is New. The old labels (ready, interested, browsing, waiting) are cleared
-- back to New, as the owner chose, and their old tracks restart as New enquiry tracks.
alter table enquiries.enquiries drop constraint if exists enquiries_label_check;--> statement-breakpoint
update enquiries.enquiries set label = null, stage = case when status = 'OPEN' then least(stage, 2) else stage end
  where label in ('ready', 'interested', 'browsing', 'waiting');--> statement-breakpoint
update enquiries.enquiries set track = 'new' where status = 'OPEN' and track not in ('new', 'hot', 'related', 'just', 'checkin', 'scheduled');--> statement-breakpoint
alter table enquiries.enquiries add constraint enquiries_label_check check (label in ('hot', 'related', 'just'));--> statement-breakpoint

-- The list: `state` is now the status (or OPEN, ANY, review, dnc), `label` a separate filter (new = no label yet),
-- `center` narrows to one center inside what the server already allows, sort `no` is the newest number first, and the
-- first page also counts what each "Added" choice would show (today, yesterday, the last 7 days, this month).
create or replace function enquiries.enq_list(p jsonb) returns jsonb language plpgsql stable as $$
declare
  v_owner text := coalesce(p->>'owner', p->>'by');
  v_centers text[] := case when p ? 'centers' then enquiries.enq_array(p->'centers') end;
  v_owners text[] := enquiries.enq_array(p->'owners');
  v_center text := nullif(p->>'center', '');
  v_state text := coalesce(p->>'state', 'OPEN');
  v_label text := nullif(p->>'label', '');
  v_contact text := p->>'contact';
  v_q text := nullif(trim(p->>'q'), '');
  v_like text := '%' || replace(replace(replace(coalesce(trim(p->>'q'), ''), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  v_digits text := regexp_replace(coalesce(p->>'q', ''), '\D', '', 'g');
  v_out jsonb;
  v_now timestamptz := (p->>'now')::timestamptz;
  v_today timestamptz := (p->>'today_end')::timestamptz;
  v_tomorrow timestamptz := (p->>'tomorrow_end')::timestamptz;
  v_week timestamptz := (p->>'week_end')::timestamptz;
  v_from timestamptz := (p->>'from')::timestamptz;
  v_to timestamptz := (p->>'to')::timestamptz;
  v_category text := p->>'category';
  v_source text := p->>'source';
  v_day0 timestamptz := (p->>'today_end')::timestamptz - interval '1 day';
  v_month timestamptz := date_trunc('month', (p->>'now')::timestamptz at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata';
begin
  with every as materialized (
    select e.id, e.status, e.label, e.due_at, e.created_at, e.closed_at, e.ask_loss, e.dnc, e.review, e.no, e.track = 'new' and e.first_contact_at is null as fresh, enquiries.enq_call_state(e.status, e.dnc, e.ask_loss, e.stock_back_at, e.due_at, e.due_end, v_now, v_today, v_tomorrow, v_week) as call
    from enquiries.enquiries e
    where (v_owner is null or e.owner_id = v_owner) and (v_centers is null or e.center_id = any (v_centers) or (e.center_id is null and e.owner_id = any (v_owners)))
      and (v_center is null or e.center_id = v_center)
      and (v_category is null or v_category = any (e.categories))
      and (v_source is null or e.source = v_source)
      and (v_label is null or (v_label = 'new' and e.label is null) or e.label = v_label)
      and (v_q is null or e.name ilike v_like or (length(v_digits) >= 4 and e.phone like '%' || v_digits || '%')
        or ('ENQ' || lpad(e.no::text, greatest(4, length(e.no::text)), '0')) ilike v_like
        or exists (select 1 from enquiries.enquiry_items i where i.enquiry_id = e.id and (i.name ilike v_like or i.code ilike v_like)))),
  base as materialized (select * from every where (v_from is null or created_at >= v_from) and (v_to is null or created_at < v_to)),
  in_state as materialized (
    select * from base where case v_state
      when 'ANY' then true when 'OPEN' then status = 'OPEN'
      when 'review' then status = 'OPEN' and review when 'dnc' then dnc
      else status = v_state end),
  found as (
    select id, row_number() over (order by
        case when p->>'sort' = 'no' then no end desc,
        case when p->>'sort' = 'new' then created_at end desc, case when p->>'sort' = 'old' then created_at end,
        status <> 'OPEN', array_position(array['over', 'due', 'later'], call) nulls last,
        case when call in ('over', 'due') then not fresh end, case when status = 'OPEN' then due_at end nulls last, closed_at desc nulls last, created_at desc, id) n
    from in_state where v_contact is null or call = v_contact or (v_contact = 'next' and call in ('over', 'due', 'later'))
    order by n limit 51 offset coalesce((p->>'offset')::int, 0))
  select jsonb_build_object('rows', coalesce((select jsonb_agg(enquiries.enq_row(e) order by f.n) from found f join enquiries.enquiries e on e.id = f.id), '[]'::jsonb))
    || case when coalesce((p->>'offset')::int, 0) > 0 then '{}'::jsonb else jsonb_build_object(
      'contact', (select jsonb_build_object('', count(*), 'next', count(*) filter (where call in ('over', 'due', 'later')), 'over', count(*) filter (where call = 'over'), 'due', count(*) filter (where call = 'due'),
        'later', count(*) filter (where call = 'later'), 'tomorrow', count(*) filter (where call = 'tomorrow'), 'week', count(*) filter (where call = 'week')) from in_state),
      'added', (select jsonb_build_object('today', count(*) filter (where created_at >= v_day0), 'yesterday', count(*) filter (where created_at >= v_day0 - interval '1 day' and created_at < v_day0),
        'week', count(*) filter (where created_at >= v_day0 - interval '6 days'), 'month', count(*) filter (where created_at >= v_month))
        from every where case v_state when 'ANY' then true when 'OPEN' then status = 'OPEN' when 'review' then status = 'OPEN' and review when 'dnc' then dnc else status = v_state end)) end
  into v_out;
  return v_out;
end $$;
--> statement-breakpoint
-- The pulse: `hot` (open Hot leads) replaces `wait`, and the overdue alert is for Hot leads. Otherwise as in 0010.
create or replace function enquiries.enq_pulse(p jsonb) returns jsonb language plpgsql stable as $$
declare
  v_owner text := p->>'owner';
  v_centers text[] := case when p ? 'centers' then enquiries.enq_array(p->'centers') end;
  v_owners text[] := enquiries.enq_array(p->'owners');
  v_me text := p->>'me';
  v_now timestamptz := (p->>'now')::timestamptz;
  v_rev text;
begin
  select coalesce((select rev from enquiries.enquiry_revisions where staff_id = coalesce(v_owner, '*')), 0)::text || '.' || (p->>'slot') || '.' || coalesce(p->>'view', '') into v_rev;
  if v_rev = p->>'rev' then return jsonb_build_object('same', true); end if;
  return (
    select jsonb_build_object('rev', v_rev,
      'todo', count(*) filter (where e.status = 'OPEN' and not e.dnc and (e.ask_loss or e.stock_back_at is not null or e.due_at < (p->>'today_end')::timestamptz)),
      'mine', count(*) filter (where e.status = 'OPEN' and not e.dnc and e.owner_id = v_me and (e.ask_loss or e.stock_back_at is not null or e.due_at < (p->>'today_end')::timestamptz)),
      'over', count(*) filter (where e.status = 'OPEN' and not e.dnc and e.due_end <= v_now),
      'open', count(*) filter (where e.status = 'OPEN'),
      'hot', count(*) filter (where e.status = 'OPEN' and e.label = 'hot'),
      'won', count(*) filter (where e.status = 'WON' and e.won_at >= (p->>'week')::timestamptz))
    from enquiries.enquiries e
    where (v_owner is null or e.owner_id = v_owner) and (v_centers is null or e.center_id = any (v_centers) or (e.center_id is null and e.owner_id = any (v_owners))) and (e.status = 'OPEN' or (e.status = 'WON' and e.won_at >= (p->>'week')::timestamptz))
  ) || jsonb_build_object('contacts', (select count(*) from enquiries.enquiries c where c.owner_id = v_me and c.contact_saved_at is null and c.status in ('OPEN', 'WON') and c.phone not like 'removed:%')) || jsonb_build_object('alerts', coalesce((
    select jsonb_agg(jsonb_build_array(a.kind, a.no, a.owner_id, a.id) order by a.rank, a.no) from (
      select x.kind, x.rank, e.no, e.owner_id, e.id from enquiries.enquiries e
      cross join lateral (
        select 'loss' kind, 1 rank where e.ask_loss and e.owner_id = v_me
        union all select 'new', 2 where e.track = 'new' and e.first_contact_at is null and e.due_at <= v_now - interval '10 minutes' and e.owner_id = v_me
        union all select 'uncalled', 3 where v_owner is null and e.owner_id <> v_me and e.track = 'new' and e.first_contact_at is null and e.due_at <= v_now - interval '30 minutes'
        union all select 'stock', 4 where e.stock_back_at is not null and e.owner_id = v_me
        union all select 'assigned', 5 where e.owner_id = v_me and e.assigned_by is not null and e.assigned_by <> v_me and e.assigned_at > v_now - interval '1 day' and e.first_contact_at is null
        union all select 'ready', 6 where v_owner is null and e.owner_id <> v_me and e.label = 'hot' and e.due_end <= v_now - interval '1 day'
        union all select 'review', 7 where v_owner is null and e.review
      ) x
      where e.status = 'OPEN' and not e.dnc and (v_owner is null or e.owner_id = v_owner) and (v_centers is null or e.center_id = any (v_centers) or (e.center_id is null and e.owner_id = any (v_owners)))
        and not exists (select 1 from enquiries.alert_dismissals d where d.staff_id = v_me and d.kind = x.kind and d.enquiry_id = e.id)
      order by x.rank, e.no limit 12) a), '[]'::jsonb));
end $$;
