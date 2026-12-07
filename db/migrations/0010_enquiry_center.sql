-- Every enquiry is registered to a center (an administrator runs the ads for every institution and registers each
-- enquiry to the center it is for). Enquiries from before this have none: they follow their owner's institution.
alter table enquiries.enquiries add column if not exists center_id text references org.centers (id) on delete set null;--> statement-breakpoint
create index if not exists enquiries_center_idx on enquiries.enquiries (center_id, created_at desc);--> statement-breakpoint

-- A list row also says which center it belongs to. Otherwise as in 0001.
create or replace function enquiries.enq_row(e enquiries.enquiries) returns jsonb language sql stable as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', e.id, 'no', e.no, 'phone', e.phone, 'name', nullif(e.name, ''), 'source', e.source, 'code', e.code,
    'categories', to_jsonb(e.categories), 'label', e.label, 'stage', e.stage, 'status', e.status, 'owner', e.owner_id, 'center', e.center_id,
    'track', e.track, 'tried', jsonb_array_length(e.tries), 'due_at', e.due_at, 'due_end', e.due_end, 'created_at', e.created_at,
    'review', nullif(e.review, false), 'cart', case when e.cart_id is not null and e.status = 'OPEN' then true end,
    'ask', nullif(e.ask_loss, false), 'dnc', nullif(e.dnc, false), 'order_no', e.order_no, 'reason', e.lost_reason,
    'detail', e.lost_detail, 'ftype', e.false_type, 'contacted', case when e.first_contact_at is not null then true end,
    'unsaved', case when e.contact_saved_at is null and e.status in ('OPEN', 'WON') and e.phone not like 'removed:%' then true end,
    'back', case when e.stock_back_at is not null and e.status = 'OPEN' then true end,
    'items', (select jsonb_agg(jsonb_build_array(i.name, i.colour, i.size, i.result) order by i.position) from enquiries.enquiry_items i where i.enquiry_id = e.id)
  ));
$$;
--> statement-breakpoint
-- An administrator's chosen view now narrows by `centers` (the enquiry's center), with `owners` only for enquiries
-- that have no center. Otherwise as in 0009.
create or replace function enquiries.enq_list(p jsonb) returns jsonb language plpgsql stable as $$
declare
  v_owner text := coalesce(p->>'owner', p->>'by');
  -- An administrator's chosen institution or center (lib/enquiries.ts): its centers, and for enquiries registered
  -- before centers were recorded, its staff.
  v_centers text[] := case when p ? 'centers' then enquiries.enq_array(p->'centers') end;
  v_owners text[] := enquiries.enq_array(p->'owners');
  v_state text := coalesce(p->>'state', 'OPEN');
  v_contact text := p->>'contact';
  v_q text := nullif(trim(p->>'q'), '');
  v_like text := '%' || replace(replace(replace(coalesce(trim(p->>'q'), ''), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  v_digits text := regexp_replace(coalesce(p->>'q', ''), '\D', '', 'g');
  v_out jsonb;
  -- Read out of the request once, not once for every enquiry.
  v_now timestamptz := (p->>'now')::timestamptz;
  v_today timestamptz := (p->>'today_end')::timestamptz;
  v_tomorrow timestamptz := (p->>'tomorrow_end')::timestamptz;
  v_week timestamptz := (p->>'week_end')::timestamptz;
  v_from timestamptz := (p->>'from')::timestamptz;
  v_to timestamptz := (p->>'to')::timestamptz;
  v_category text := p->>'category';
  v_source text := p->>'source';
begin
  with base as materialized (
    select e.id, e.status, e.label, e.due_at, e.created_at, e.closed_at, e.ask_loss, e.dnc, e.review, e.cart_id, e.track = 'new' and e.first_contact_at is null as fresh, enquiries.enq_call_state(e.status, e.dnc, e.ask_loss, e.stock_back_at, e.due_at, e.due_end, v_now, v_today, v_tomorrow, v_week) as call
    from enquiries.enquiries e
    where (v_owner is null or e.owner_id = v_owner) and (v_centers is null or e.center_id = any (v_centers) or (e.center_id is null and e.owner_id = any (v_owners)))
      and (v_from is null or e.created_at >= v_from) and (v_to is null or e.created_at < v_to)
      and (v_category is null or v_category = any (e.categories))
      and (v_source is null or e.source = v_source)
      and (v_q is null or e.name ilike v_like or (length(v_digits) >= 4 and e.phone like '%' || v_digits || '%')
        or ('ENQ' || lpad(e.no::text, greatest(4, length(e.no::text)), '0')) ilike v_like
        or exists (select 1 from enquiries.enquiry_items i where i.enquiry_id = e.id and (i.name ilike v_like or i.code ilike v_like)))),
  in_state as materialized (
    select * from base where case v_state
      when 'ANY' then true when 'OPEN' then status = 'OPEN'
      when 'new' then status = 'OPEN' and label is null when 'cart' then status = 'OPEN' and cart_id is not null
      when 'review' then status = 'OPEN' and review when 'dnc' then dnc
      when 'ready' then status = 'OPEN' and label = 'ready' when 'interested' then status = 'OPEN' and label = 'interested'
      when 'browsing' then status = 'OPEN' and label = 'browsing' when 'waiting' then status = 'OPEN' and label = 'waiting'
      else status = v_state end),
  found as (
    select id, row_number() over (order by
        case when p->>'sort' = 'new' then created_at end desc, case when p->>'sort' = 'old' then created_at end,
        status <> 'OPEN', array_position(array['over', 'due', 'later'], call) nulls last,
        case when call in ('over', 'due') then not fresh end, case when status = 'OPEN' then due_at end nulls last, closed_at desc nulls last, created_at desc, id) n
    from in_state where v_contact is null or call = v_contact or (v_contact = 'next' and call in ('over', 'due', 'later'))
    order by n limit 51 offset coalesce((p->>'offset')::int, 0))
  select jsonb_build_object('rows', coalesce((select jsonb_agg(enquiries.enq_row(e) order by f.n) from found f join enquiries.enquiries e on e.id = f.id), '[]'::jsonb))
    || case when coalesce((p->>'offset')::int, 0) > 0 then '{}'::jsonb else jsonb_build_object(
      'contact', (select jsonb_build_object('', count(*), 'next', count(*) filter (where call in ('over', 'due', 'later')), 'over', count(*) filter (where call = 'over'), 'due', count(*) filter (where call = 'due'),
        'later', count(*) filter (where call = 'later'), 'tomorrow', count(*) filter (where call = 'tomorrow'), 'week', count(*) filter (where call = 'week'))
        -- With a closed state chosen, these are what choosing one would show: it goes back to open enquiries.
        from (select call from in_state where v_state not in ('WON', 'LOST', 'UNQUALIFIED', 'NOREPLY', 'FALSE', 'ANY', 'dnc') union all select call from base where v_state in ('WON', 'LOST', 'UNQUALIFIED', 'NOREPLY', 'FALSE', 'ANY', 'dnc') and status = 'OPEN') c)
        || jsonb_build_object('', (select count(*) from in_state)),
      'state', (select jsonb_build_object('OPEN', count(*) filter (where status = 'OPEN'), 'ANY', count(*), 'new', count(*) filter (where status = 'OPEN' and label is null),
        'ready', count(*) filter (where status = 'OPEN' and label = 'ready'), 'interested', count(*) filter (where status = 'OPEN' and label = 'interested'), 'browsing', count(*) filter (where status = 'OPEN' and label = 'browsing'),
        'waiting', count(*) filter (where status = 'OPEN' and label = 'waiting'), 'cart', count(*) filter (where status = 'OPEN' and cart_id is not null), 'review', count(*) filter (where status = 'OPEN' and review),
        'dnc', count(*) filter (where dnc), 'WON', count(*) filter (where status = 'WON'), 'LOST', count(*) filter (where status = 'LOST'), 'UNQUALIFIED', count(*) filter (where status = 'UNQUALIFIED'),
        'NOREPLY', count(*) filter (where status = 'NOREPLY'), 'FALSE', count(*) filter (where status = 'FALSE')) from base)) end
  into v_out;
  return v_out;
end $$;
--> statement-breakpoint
create or replace function enquiries.enq_pulse(p jsonb) returns jsonb language plpgsql stable as $$
declare
  v_owner text := p->>'owner';
  -- An administrator's chosen institution or center (lib/enquiries.ts): its centers, and for enquiries registered
  -- before centers were recorded, its staff.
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
      'wait', count(*) filter (where e.status = 'OPEN' and e.label = 'waiting'),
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
        union all select 'ready', 6 where v_owner is null and e.owner_id <> v_me and e.track = 'ready' and e.due_end <= v_now - interval '1 day'
        union all select 'review', 7 where v_owner is null and e.review
      ) x
      where e.status = 'OPEN' and not e.dnc and (v_owner is null or e.owner_id = v_owner) and (v_centers is null or e.center_id = any (v_centers) or (e.center_id is null and e.owner_id = any (v_owners)))
        and not exists (select 1 from enquiries.alert_dismissals d where d.staff_id = v_me and d.kind = x.kind and d.enquiry_id = e.id)
      order by x.rank, e.no limit 12) a), '[]'::jsonb));
end $$;
--> statement-breakpoint
create or replace function enquiries.enq_next(p jsonb) returns jsonb language sql stable as $$
  with due as materialized (
    select e.*, enquiries.enq_call_state(e.status, e.dnc, e.ask_loss, e.stock_back_at, e.due_at, e.due_end, (p->>'now')::timestamptz, (p->>'today_end')::timestamptz, (p->>'tomorrow_end')::timestamptz, (p->>'week_end')::timestamptz) as call_state
    from enquiries.enquiries e where e.status = 'OPEN' and not e.dnc and (p->>'owner' is null or e.owner_id = p->>'owner') and (p->'centers' is null or e.center_id = any (enquiries.enq_array(p->'centers')) or (e.center_id is null and e.owner_id = any (enquiries.enq_array(p->'owners'))))
      and (e.ask_loss or e.stock_back_at is not null or e.due_at < (p->>'today_end')::timestamptz)),
  ranked as (
    select id, call_state, row_number() over (partition by call_state order by (track = 'new' and first_contact_at is null) desc, ask_loss desc, due_at, id) n from due)
  select jsonb_build_object(
    'over', (select count(*) from due where call_state = 'over'), 'due', (select count(*) from due where call_state = 'due'), 'later', (select count(*) from due where call_state = 'later'),
    'rows', coalesce((select jsonb_agg(jsonb_build_array(e.id, e.no, e.phone, r.call_state) order by array_position(array['over', 'due', 'later'], r.call_state), r.n)
      from ranked r join enquiries.enquiries e on e.id = r.id where r.n <= 12), '[]'::jsonb));
$$;
--> statement-breakpoint
create or replace function enquiries.enq_report(p jsonb) returns jsonb language plpgsql stable as $$
declare v_out jsonb;
  -- An administrator's chosen institution or center (lib/enquiries.ts): its centers, and for enquiries registered
  -- before centers were recorded, its staff.
  v_centers text[] := case when p ? 'centers' then enquiries.enq_array(p->'centers') end;
  v_owners text[] := enquiries.enq_array(p->'owners');
begin
  with base as materialized (
    select e.*, exists (select 1 from enquiries.enquiry_items i where i.enquiry_id = e.id and not i.from_order) has_item from enquiries.enquiries e
    where e.created_at >= (p->>'from')::timestamptz and e.created_at < (p->>'to')::timestamptz
      and (p->>'owner' is null or e.owner_id = p->>'owner') and (v_centers is null or e.center_id = any (v_centers) or (e.center_id is null and e.owner_id = any (v_owners))) and (p->>'category' is null or p->>'category' = any (e.categories)) and (p->>'source' is null or e.source = p->>'source')),
  real as (select * from base where status <> 'FALSE'),
  items as (
    select i.*, e.phone, e.status, e.id eid from real e join enquiries.enquiry_items i on i.enquiry_id = e.id and not i.from_order)
  select case p->>'tab'
    when 'why' then jsonb_build_object(
      'steps', (select jsonb_build_array(count(*), count(*) filter (where stage >= 2), count(*) filter (where qualified_at is not null), count(*) filter (where stage >= 4), count(*) filter (where stage >= 5), count(*) filter (where status = 'WON')) from real),
      'reasons', (select coalesce(jsonb_agg(jsonb_build_array(r, n) order by n desc), '[]') from (select coalesce(lost_reason, 'Not recorded') r, count(*) n from real where status = 'LOST' group by 1) t),
      'details', (select coalesce(jsonb_agg(jsonb_build_array(r, d, n) order by n desc), '[]') from (select lost_reason r, lost_detail d, count(*) n from real where status = 'LOST' and lost_detail is not null group by 1, 2 order by 3 desc limit 20) t),
      'byCategory', (select coalesce(jsonb_agg(jsonb_build_array(c, n, rs) order by n desc), '[]') from (
        select c, sum(n) n, jsonb_object_agg(r, n) rs from (select c, coalesce(lost_reason, 'Other') r, count(*) n from real, unnest(case when categories = '{}' then array['Not known'] else categories end) c where status = 'LOST' group by 1, 2) x group by c) t),
      'speed', (select coalesce(jsonb_agg(jsonb_build_array(b, n, w) order by b), '[]') from (
        select case when m <= 5 then 0 when m <= 15 then 1 when m <= 60 then 2 else 3 end b, count(*) n, count(*) filter (where status = 'WON') w
        from (select status, extract(epoch from first_contact_at - created_at) / 60 m from real where qualified_at is not null and first_contact_at is not null) s group by 1) t),
      'staff', (select coalesce(jsonb_agg(jsonb_build_array(owner_id, n, q, w, l, vague) order by n desc), '[]') from (
        select owner_id, count(*) n, count(*) filter (where qualified_at is not null) q, count(*) filter (where status = 'WON') w, count(*) filter (where status = 'LOST') l,
          count(*) filter (where status = 'LOST' and lost_reason in ('Went quiet', 'Other')) vague from real group by 1) t))
    when 'products' then jsonb_build_object(
      'recorded', (select jsonb_build_array(count(*) filter (where has_item), count(*)) from real),
      'rows', (select coalesce(jsonb_agg(jsonb_build_array(name, a, b, c, d, o, pid) order by a desc), '[]') from (
        select product_id pid, max(name) name, count(distinct phone) a, count(distinct phone) filter (where result = 'BOUGHT') b, count(distinct phone) filter (where result = 'CANT') c,
          count(distinct phone) filter (where result in ('CHOSE', 'DIFFERENT', 'QUIET')) d, count(distinct phone) filter (where result in ('ASKED', 'WAITING')) o
        from items where product_id is not null group by product_id order by a desc limit 60) t),
      'cant', (select coalesce(jsonb_agg(jsonb_build_array(name, colour, size, n, pieces, why, pid) order by n desc, pieces desc), '[]') from (
        select product_id pid, max(name) name, colour, size, count(distinct phone) n, sum(qty) pieces, mode() within group (order by why) why from items where product_id is not null and result = 'CANT' group by product_id, colour, size order by 4 desc limit 60) t),
      'other', (select coalesce(jsonb_agg(jsonb_build_array(name, category, n) order by n desc), '[]') from (
        select min(name) name, category, count(distinct phone) n from items where product_id is null group by lower(name), category order by 3 desc limit 40) t),
      'missed', case when (p->>'money')::boolean then (select coalesce(sum(qty * price), 0) from items where result = 'CANT') end)
    when 'sources' then jsonb_build_object('rows', (select coalesce(jsonb_agg(jsonb_build_array(source, n, f, q, w, l, v) order by n desc), '[]') from (
        select source, count(*) n, count(*) filter (where status = 'FALSE') f, count(*) filter (where qualified_at is not null and status <> 'FALSE') q, count(*) filter (where status = 'WON') w,
          count(*) filter (where status = 'LOST') l, case when (p->>'money')::boolean then coalesce(sum(won_value) filter (where status = 'WON'), 0) end v from base group by 1) t))
    when 'false' then jsonb_build_object(
      'types', (select coalesce(jsonb_agg(jsonb_build_array(t, n) order by n desc), '[]') from (select false_type t, count(*) n from base where status = 'FALSE' group by 1) x),
      'staff', (select coalesce(jsonb_agg(jsonb_build_array(owner_id, n, f) order by f desc), '[]') from (select owner_id, count(*) n, count(*) filter (where status = 'FALSE') f from base group by 1) x))
    end
    || jsonb_build_object('total', (select jsonb_build_array(count(*), count(*) filter (where status = 'FALSE'), count(*) filter (where qualified_at is not null and status <> 'FALSE'), count(*) filter (where status = 'WON')) from base),
      'cantPeople', (select count(distinct phone) from items where result = 'CANT'))
  into v_out;
  return coalesce(v_out, '{}'::jsonb);
end $$;
--> statement-breakpoint
create or replace function enquiries.enq_report_rows(p jsonb) returns jsonb language sql stable as $$
  with hit as materialized (
    select e.* from enquiries.enquiries e
    where e.created_at >= (p->>'from')::timestamptz and e.created_at < (p->>'to')::timestamptz
      and (p->>'owner' is null or e.owner_id = p->>'owner') and (p->'centers' is null or e.center_id = any (enquiries.enq_array(p->'centers')) or (e.center_id is null and e.owner_id = any (enquiries.enq_array(p->'owners')))) and (p->>'category' is null or p->>'category' = any (e.categories)) and (p->>'source' is null or e.source = p->>'source')
      and case p->>'kind'
        when 'product' then e.status <> 'FALSE' and exists (select 1 from enquiries.enquiry_items i where i.enquiry_id = e.id and not i.from_order and i.product_id = p->>'a'
          and (p->>'b' is null or i.result = any (string_to_array(p->>'b', ','))))
        when 'cant' then e.status <> 'FALSE' and exists (select 1 from enquiries.enquiry_items i where i.enquiry_id = e.id and not i.from_order and i.product_id = p->>'a' and i.result = 'CANT' and i.colour = coalesce(p->>'b', '') and i.size = coalesce(p->>'c', ''))
        when 'other' then e.status <> 'FALSE' and exists (select 1 from enquiries.enquiry_items i where i.enquiry_id = e.id and not i.from_order and i.product_id is null and lower(i.name) = lower(p->>'a') and i.category = coalesce(p->>'b', ''))
        when 'anyCant' then e.status <> 'FALSE' and exists (select 1 from enquiries.enquiry_items i where i.enquiry_id = e.id and not i.from_order and i.result = 'CANT')
        when 'reason' then e.status = 'LOST' and coalesce(e.lost_reason, 'Not recorded') = p->>'a' and (p->>'b' is null or e.lost_detail = p->>'b')
        when 'lostCategory' then e.status = 'LOST' and (p->>'a' = any (e.categories) or (p->>'a' = 'Not known' and e.categories = '{}'))
        when 'source' then e.source = p->>'a' and case p->>'b' when 'FALSE' then e.status = 'FALSE' when 'WON' then e.status = 'WON' when 'LOST' then e.status = 'LOST' when 'QUALIFIED' then e.qualified_at is not null and e.status <> 'FALSE' else true end
        when 'ftype' then e.status = 'FALSE' and e.false_type = p->>'a'
        when 'step' then e.status <> 'FALSE' and case (p->>'a')::int when 0 then true when 1 then e.stage >= 2 when 2 then e.qualified_at is not null when 3 then e.stage >= 4 when 4 then e.stage >= 5 else e.status = 'WON' end
        else false end)
  select jsonb_build_object('total', (select count(*) from hit), 'rows', coalesce((
    select jsonb_agg(jsonb_build_array(h.id, h.no, case when (p->>'phones')::boolean then h.phone end, h.name, h.owner_id, h.status, coalesce(h.lost_reason, h.false_type), h.lost_detail, h.created_at,
      (select string_agg(concat_ws(' ', i.name, nullif(i.colour, ''), nullif(i.size, '')), ', ' order by i.position) from enquiries.enquiry_items i where i.enquiry_id = h.id and not i.from_order)) order by h.created_at desc, h.id)
    from (select * from hit order by created_at desc, id limit least(500, coalesce((p->>'limit')::int, 50)) offset coalesce((p->>'offset')::int, 0)) h), '[]'::jsonb));
$$;
