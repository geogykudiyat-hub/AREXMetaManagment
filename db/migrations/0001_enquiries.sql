-- Enquiries: every chat the shop gets, its follow-ups, the products asked for, why a sale
-- did not happen, and the customer lists made from that for Meta.
--
-- Adapted for this app from the shop's original file:
--  * The tables and functions live in their own schema, `enquiries`; `public` is left alone.
--  * The app reaches them with its own restricted login, not Supabase's secret key: access is
--    granted by db/lock-data-api.sql (run after every migration), which also turns on Row Level
--    Security and shuts out the Data API roles. So there are no service_role grants and no
--    `notify pgrst` here.
--  * Orders, products and the Meta Ads opt-out list come from the shop. Until a source is
--    connected they are empty tables in `shop` (shop.orders, shop.products) and
--    enquiries.meta_ad_opt_outs, so every function works and simply finds nothing.
--
-- Each function takes one JSON argument and answers with only what was asked for: the counting,
-- filtering and comparing happen here, so little leaves the database. Each runs in one
-- transaction. Nothing here changes or deletes existing data. Safe to run more than once.
--
-- Identifiers are text, and the staff, product and order ids carry no foreign key: an enquiry
-- has to survive the removal of the staff member or product it names. Staff ids are the text of
-- accounts.users.id. Money is whole rupees and phones are written as customers'.

create schema if not exists enquiries;
create schema if not exists shop;

-- ------------------------------------------------------------------ from the shop (empty until connected)

create table if not exists shop.orders (
  id text primary key,
  status text not null default 'PLACED',
  customer_phone text not null,
  created_at timestamptz not null default now(),
  -- The shop's own order: lines [{ productId, status, categories? … }], cartId, exchange fields.
  data jsonb not null default '{}'::jsonb
);
create index if not exists orders_created_idx on shop.orders (created_at desc);
create index if not exists orders_phone_idx on shop.orders (customer_phone);

create table if not exists shop.products (
  id text primary key,
  -- The shop's own product: { name, categories: [...] … }.
  data jsonb not null default '{}'::jsonb
);

-- The opt-out every part of Meta Ads obeys: a number here is never sent to Meta.
create table if not exists enquiries.meta_ad_opt_outs (
  phone_key text primary key,
  source_kind text not null,
  source_id text,
  opted_out_by text,
  created_at timestamptz not null default now()
);

-- ------------------------------------------------------------------ enquiries

create table if not exists enquiries.enquiry_settings (
  id integer primary key check (id = 1),
  data jsonb not null default '{}'::jsonb,
  next_no integer not null default 1,
  version integer not null default 1,
  updated_at timestamptz not null default now()
);

insert into enquiries.enquiry_settings (id) values (1) on conflict (id) do nothing;

create table if not exists enquiries.enquiries (
  id text primary key,
  no integer not null unique,
  request_key text not null unique,
  -- As customers are kept: 9876543210, or +447700900123 abroad.
  phone text not null,
  name text not null default '',
  source text not null check (source in ('AD', 'REFERRED', 'SOCIAL', 'OTHER')),
  code text,
  categories text[] not null default '{}',
  label text check (label in ('ready', 'interested', 'browsing', 'waiting')),
  stage integer not null default 1 check (stage between 1 and 6),
  status text not null default 'OPEN' check (status in ('OPEN', 'WON', 'LOST', 'UNQUALIFIED', 'FALSE', 'NOREPLY')),
  owner_id text not null,
  created_by text not null,
  assigned_at timestamptz not null default now(),
  assigned_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version integer not null default 1,
  track text not null default 'new',
  return_track text,
  cycle_at timestamptz not null default now(),
  -- The start of each window a try was made in, in milliseconds, this cycle only.
  tries jsonb not null default '[]'::jsonb,
  due_at timestamptz,
  due_end timestamptz,
  first_contact_at timestamptz,
  replies integer not null default 0,
  review boolean not null default false,
  qualified_at timestamptz,
  price_at timestamptz,
  cart_id text,
  ask_loss boolean not null default false,
  order_id text unique,
  order_no text,
  won_at timestamptz,
  won_value bigint,
  sold_by text,
  closed_at timestamptz,
  lost_reason text,
  lost_detail text,
  lost_note text,
  want_price integer,
  false_type text,
  dnc boolean not null default false,
  meta_out boolean not null default false,
  -- What undoing a false lead, or a cancelled order, goes back to.
  prior jsonb,
  -- Which alerts have already been pushed, so none is pushed twice.
  alerted jsonb not null default '{}'::jsonb,
  stock_back_at timestamptz,
  -- When the person was told how their number is used, and by whom it was recorded.
  told_at timestamptz,
  told_by text,
  -- Saved in the handler's own phone as ENQ0001, so a chat shows its enquiry. Handed on,
  -- it is unsaved again: that is another phone.
  contact_saved_at timestamptz
);

create index if not exists enquiries_contact_unsaved_idx
  on enquiries.enquiries (owner_id, created_at desc) where contact_saved_at is null and status in ('OPEN', 'WON');
create unique index if not exists enquiries_one_open_per_phone_idx
  on enquiries.enquiries (phone) where status = 'OPEN';
create index if not exists enquiries_owner_due_idx
  on enquiries.enquiries (owner_id, due_at) where status = 'OPEN';
create index if not exists enquiries_due_idx
  on enquiries.enquiries (due_at) where status = 'OPEN';
create index if not exists enquiries_created_idx
  on enquiries.enquiries (created_at desc);
create index if not exists enquiries_phone_idx
  on enquiries.enquiries (phone);
create index if not exists enquiries_cart_idx
  on enquiries.enquiries (cart_id) where cart_id is not null;

create table if not exists enquiries.enquiry_items (
  id text primary key,
  enquiry_id text not null references enquiries.enquiries (id) on delete restrict,
  position integer not null default 0,
  -- Null for something that is not in the catalogue.
  product_id text,
  colour_id text,
  size_id text,
  -- As they were that day, so a later rename or price change alters nothing.
  name text not null,
  code text not null default '',
  colour text not null default '',
  size text not null default '',
  category text not null default '',
  price integer,
  stock integer,
  qty integer not null default 1,
  result text not null default 'ASKED' check (result in ('ASKED', 'BOUGHT', 'DIFFERENT', 'CANT', 'CHOSE', 'WAITING', 'QUIET')),
  why text,
  -- The result before an order filled it in, put back if that order is cancelled.
  prior text,
  prior_why text,
  -- Added by the order itself, so removed again if the order is cancelled.
  from_order boolean not null default false,
  -- What the app thinks happened, waiting for a person to agree: 'Sold out before they paid'.
  suggest text,
  asked_at timestamptz not null default now()
);

create index if not exists enquiry_items_enquiry_idx
  on enquiries.enquiry_items (enquiry_id, position);
create index if not exists enquiry_items_product_idx
  on enquiries.enquiry_items (product_id, asked_at);
create index if not exists enquiry_items_waiting_idx
  on enquiries.enquiry_items (product_id) where result = 'WAITING';

-- Every contact and every change. Never edited, never deleted.
create table if not exists enquiries.enquiry_events (
  id bigint generated always as identity primary key,
  enquiry_id text not null references enquiries.enquiries (id) on delete restrict,
  at timestamptz not null default now(),
  actor_id text,
  action text not null,
  detail text not null default '',
  data jsonb
);
create index if not exists enquiry_events_actor_idx
  on enquiries.enquiry_events (actor_id);
create index if not exists enquiry_events_enquiry_idx
  on enquiries.enquiry_events (enquiry_id, id desc);

-- A number per person that moves whenever something they can see changes ('*' is
-- everyone's, for managers). A screen asks only "is it still 41?".
create table if not exists enquiries.enquiry_revisions (
  staff_id text primary key,
  rev bigint not null default 1,
  updated_at timestamptz not null default now()
);

create table if not exists enquiries.enquiry_audiences (
  id text primary key,
  kind text not null check (kind in ('QUALIFIED', 'BUYERS', 'BEST', 'CONSIDERING', 'SIZE', 'RECENT', 'FALSE')),
  label text not null,
  categories text[] not null default '{}',
  enabled boolean not null default false,
  meta_id text,
  lookalike_id text,
  people integer not null default 0,
  attempted_at timestamptz,
  synced_at timestamptz,
  claimed_at timestamptz,
  failed boolean not null default false,
  note text,
  needs_confirm boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (kind, label)
);
create table if not exists enquiries.enquiry_audience_members (
  audience_id text not null references enquiries.enquiry_audiences (id) on delete cascade,
  phone_hash text not null,
  added_at timestamptz not null default now(),
  primary key (audience_id, phone_hash)
);

-- ------------------------------------------------------------------ small helpers

create or replace function enquiries.enq_touch(p_staff text[]) returns void language sql as $$
  insert into enquiries.enquiry_revisions (staff_id, rev)
  select distinct s, 1 from unnest(p_staff || array['*']) s where s is not null
  on conflict (staff_id) do update set rev = enquiries.enquiry_revisions.rev + 1, updated_at = now();
$$;

create or replace function enquiries.enq_array(p jsonb) returns text[] language sql immutable as $$
  select coalesce(array_agg(x), '{}') from jsonb_array_elements_text(case when jsonb_typeof(p) = 'array' then p else '[]'::jsonb end) x;
$$;

-- The phone as Meta wants it, scrambled: digits with the country code.
create or replace function enquiries.enq_phone_hash(p text) returns text language sql immutable as $$
  select case
    when p ~ '^\d{10}$' then encode(sha256(convert_to('91' || p, 'UTF8')), 'hex')
    when p ~ '^\+[1-9]\d{6,14}$' then encode(sha256(convert_to(substr(p, 2), 'UTF8')), 'hex')
  end;
$$;

-- What a list row needs and nothing more.
create or replace function enquiries.enq_row(e enquiries.enquiries) returns jsonb language sql stable as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', e.id, 'no', e.no, 'phone', e.phone, 'name', nullif(e.name, ''), 'source', e.source, 'code', e.code,
    'categories', to_jsonb(e.categories), 'label', e.label, 'stage', e.stage, 'status', e.status, 'owner', e.owner_id,
    'track', e.track, 'tried', jsonb_array_length(e.tries), 'due_at', e.due_at, 'due_end', e.due_end, 'created_at', e.created_at,
    'review', nullif(e.review, false), 'cart', case when e.cart_id is not null and e.status = 'OPEN' then true end,
    'ask', nullif(e.ask_loss, false), 'dnc', nullif(e.dnc, false), 'order_no', e.order_no, 'reason', e.lost_reason,
    'detail', e.lost_detail, 'ftype', e.false_type, 'contacted', case when e.first_contact_at is not null then true end,
    'unsaved', case when e.contact_saved_at is null and e.status in ('OPEN', 'WON') and e.phone not like 'removed:%' then true end,
    'back', case when e.stock_back_at is not null and e.status = 'OPEN' then true end,
    'items', (select jsonb_agg(jsonb_build_array(i.name, i.colour, i.size, i.result) order by i.position) from enquiries.enquiry_items i where i.enquiry_id = e.id)
  ));
$$;

create or replace function enquiries.enq_replace_items(p_id text, p_items jsonb) returns void language plpgsql as $$
begin
  -- What a sale recorded stays, whatever a form that was open before it leaves out.
  delete from enquiries.enquiry_items where enquiry_id = p_id and not from_order and result not in ('BOUGHT', 'DIFFERENT') and not exists (select 1 from jsonb_array_elements(p_items) x where x->>'id' = enquiries.enquiry_items.id);
  insert into enquiries.enquiry_items (id, enquiry_id, position, product_id, colour_id, size_id, name, code, colour, size, category, price, stock, qty, result, why, suggest)
  -- An id already used by another enquiry would be skipped, so this one is given its own.
  select case when exists (select 1 from enquiries.enquiry_items o where o.id = x->>'id' and o.enquiry_id <> p_id) then gen_random_uuid()::text else x->>'id' end, p_id, n::int, x->>'product_id', x->>'colour_id', x->>'size_id', x->>'name', coalesce(x->>'code', ''), coalesce(x->>'colour', ''),
         coalesce(x->>'size', ''), coalesce(x->>'category', ''), (x->>'price')::int, (x->>'stock')::int, coalesce((x->>'qty')::int, 1), coalesce(x->>'result', 'ASKED'), x->>'why', x->>'suggest'
    from jsonb_array_elements(p_items) with ordinality t(x, n)
  -- Only the result and place of one already recorded can change: the rest is that day's.
  on conflict (id) do update set position = excluded.position, qty = excluded.qty, result = excluded.result, why = excluded.why,
      suggest = case when excluded.result = enquiries.enquiry_items.result then excluded.suggest end
    where enquiries.enquiry_items.enquiry_id = excluded.enquiry_id;
end $$;

-- ------------------------------------------------------------------ reading

-- Where an open enquiry stands with its next contact.
create or replace function enquiries.enq_call_state(p_status text, p_dnc boolean, p_ask boolean, p_back timestamptz, p_due timestamptz, p_end timestamptz, p_now timestamptz, p_today timestamptz, p_tomorrow timestamptz, p_week timestamptz)
returns text language sql immutable as $$
  select case
    when p_status <> 'OPEN' or p_dnc then 'none'
    when p_ask or p_back is not null then 'due'
    when p_due is null then 'none'
    when p_end <= p_now then 'over'
    when p_due <= p_now then 'due'
    when p_due < p_today then 'later'
    when p_due < p_tomorrow then 'tomorrow'
    when p_due < p_week then 'week'
    else 'after' end;
$$;

-- { owner?, contact, state, from?, to?, sort, q?, category?, source?, by?, offset } -> 50 rows and one more, and on the
-- first page how many each filter would show. contact: next, over, due, later, tomorrow, week. state: OPEN, ANY, a label, cart, review, dnc or a closed status.
create or replace function enquiries.enq_list(p jsonb) returns jsonb language plpgsql stable as $$
declare
  v_owner text := coalesce(p->>'owner', p->>'by');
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
    where (v_owner is null or e.owner_id = v_owner)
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

-- { owner?, rev?, now, today_end, week } -> { same } or the counts and alerts. The small question screens keep asking.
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
      order by x.rank, e.no limit 12) a), '[]'::jsonb));
end $$;

-- { owner?, now, today_end } -> who to call next: the counts, and the most urgent few of each kind.
create or replace function enquiries.enq_next(p jsonb) returns jsonb language sql stable as $$
  with due as materialized (
    select e.*, enquiries.enq_call_state(e.status, e.dnc, e.ask_loss, e.stock_back_at, e.due_at, e.due_end, (p->>'now')::timestamptz, (p->>'today_end')::timestamptz, (p->>'tomorrow_end')::timestamptz, (p->>'week_end')::timestamptz) as call_state
    from enquiries.enquiries e where e.status = 'OPEN' and not e.dnc and (p->>'owner' is null or e.owner_id = p->>'owner')
      and (e.ask_loss or e.stock_back_at is not null or e.due_at < (p->>'today_end')::timestamptz)),
  ranked as (
    select id, call_state, row_number() over (partition by call_state order by (track = 'new' and first_contact_at is null) desc, ask_loss desc, due_at, id) n from due)
  select jsonb_build_object(
    'over', (select count(*) from due where call_state = 'over'), 'due', (select count(*) from due where call_state = 'due'), 'later', (select count(*) from due where call_state = 'later'),
    'rows', coalesce((select jsonb_agg(jsonb_build_array(e.id, e.no, e.phone, r.call_state) order by array_position(array['over', 'due', 'later'], r.call_state), r.n)
      from ranked r join enquiries.enquiries e on e.id = r.id where r.n <= 12), '[]'::jsonb));
$$;

-- { owner, ids? } -> contacts this person's phone does not have yet: [id, number, phone].
create or replace function enquiries.enq_contacts(p jsonb) returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(jsonb_build_array(id, no, phone) order by created_at desc, id), '[]'::jsonb) from (
    select * from enquiries.enquiries where owner_id = p->>'owner' and phone not like 'removed:%' and status <> 'FALSE'
      and case when p ? 'ids' then id = any (enquiries.enq_array(p->'ids')) else contact_saved_at is null and status in ('OPEN', 'WON') end
    order by created_at desc, id limit 100) t;
$$;

-- { owner, ids, saved } -> marks them. Only this person's own, and only those not already marked.
create or replace function enquiries.enq_contacts_mark(p jsonb) returns jsonb language plpgsql as $$
declare v_count integer;
begin
  with done as (
    update enquiries.enquiries set contact_saved_at = case when (p->>'saved')::boolean then now() end
    where owner_id = p->>'owner' and id = any (enquiries.enq_array(p->'ids')) and (contact_saved_at is null) = (p->>'saved')::boolean returning id),
  noted as (insert into enquiries.enquiry_events (enquiry_id, actor_id, action) select id, p->>'owner', case when (p->>'saved')::boolean then 'Contact saved' else 'Contact not saved' end from done returning 1)
  select count(*) into v_count from noted;
  if v_count > 0 then perform enquiries.enq_touch(array[p->>'owner']); end if;
  return jsonb_build_object('marked', v_count);
end $$;

-- A message with the privacy line was opened or copied. Kept apart from the version, so a form already open still saves.
create or replace function enquiries.enq_told(p jsonb) returns jsonb language plpgsql as $$
begin
  update enquiries.enquiries set told_at = now(), told_by = p->>'actor' where id = p->>'id' and told_at is null and (p->>'owner' is null or owner_id = p->>'owner');
  if found then insert into enquiries.enquiry_events (enquiry_id, actor_id, action) values (p->>'id', p->>'actor', 'Privacy line in a message'); end if;
  return '{}'::jsonb;
end $$;

-- { id, owner? } -> everything one enquiry's page shows, or null when this person may not see it.
create or replace function enquiries.enq_get(p jsonb) returns jsonb language sql stable as $$
  select jsonb_strip_nulls(to_jsonb(e) - 'request_key' - 'alerted' - 'prior' - 'updated_at')
    || jsonb_build_object(
      'tries', e.tries, 'categories', to_jsonb(e.categories), 'has_prior', e.prior is not null,
      'items', coalesce((select jsonb_agg(jsonb_strip_nulls(to_jsonb(i) - 'enquiry_id' - 'position' - 'prior' - 'prior_why' - 'asked_at' - 'from_order') order by i.position) from enquiries.enquiry_items i where i.enquiry_id = e.id), '[]'::jsonb),
      'events', case when p ? 'bare' then '[]'::jsonb else coalesce((select jsonb_agg(jsonb_build_array(v.at, v.actor_id, v.action, v.detail) order by v.id desc)
        from (select * from enquiries.enquiry_events where enquiry_id = e.id order by id desc limit 40) v), '[]'::jsonb) end)
  from enquiries.enquiries e
  where e.id = p->>'id' and (p->>'owner' is null or e.owner_id = p->>'owner');
$$;

-- { phone } -> who is already handling this number, or how it was last closed.
create or replace function enquiries.enq_phone(p jsonb) returns jsonb language sql stable as $$
  select coalesce((
    select jsonb_build_object('id', e.id, 'no', e.no, 'owner', e.owner_id, 'status', e.status, 'dnc', e.dnc, 'type', e.false_type, 'at', e.closed_at, 'source', e.source)
    from enquiries.enquiries e where e.phone = p->>'phone' order by (e.status = 'OPEN') desc, e.created_at desc limit 1), 'null'::jsonb);
$$;

create or replace function enquiries.enq_customer(p jsonb) returns jsonb language sql stable as $$
  select jsonb_build_object('total', count(*), 'won', count(*) filter (where status = 'WON'),
    'open', (select jsonb_build_array(o.id, o.no) from enquiries.enquiries o where o.phone = p->>'phone' and o.status = 'OPEN' and (p->>'owner' is null or o.owner_id = p->>'owner')))
  from enquiries.enquiries where phone = p->>'phone' and status <> 'FALSE' and (p->>'owner' is null or owner_id = p->>'owner');
$$;

create or replace function enquiries.enq_settings(p jsonb) returns jsonb language sql stable as $$
  select data || jsonb_build_object('version', version) from enquiries.enquiry_settings where id = 1;
$$;

create or replace function enquiries.enq_settings_save(p jsonb) returns jsonb language plpgsql as $$
begin
  update enquiries.enquiry_settings set data = p->'data', version = version + 1, updated_at = now() where id = 1 and version = (p->>'version')::int;
  if not found then return jsonb_build_object('conflict', true); end if;
  return enquiries.enq_settings('{}');
end $$;

-- The open enquiries whose due time may move, and their new due times.
create or replace function enquiries.enq_open_schedules(p jsonb) returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(jsonb_build_array(id, owner_id, track, cycle_at, tries)), '[]'::jsonb) from enquiries.enquiries
  where status = 'OPEN' and (p->'owners' is null or owner_id = any (enquiries.enq_array(p->'owners')));
$$;
create or replace function enquiries.enq_set_due(p jsonb) returns jsonb language plpgsql as $$
declare v_owners text[];
begin
  with changed as (
    update enquiries.enquiries e set due_at = (x->>1)::timestamptz, due_end = (x->>2)::timestamptz
    from jsonb_array_elements(p->'rows') x where e.id = x->>0 and e.status = 'OPEN'
      -- A try made since the read moved it on; the new time is already right.
      and jsonb_array_length(e.tries) = (x->>3)::int
    returning e.owner_id)
  select array_agg(distinct owner_id) into v_owners from changed;
  perform enquiries.enq_touch(coalesce(v_owners, '{}'));
  return '{}'::jsonb;
end $$;

-- ------------------------------------------------------------------ writing

create or replace function enquiries.enq_create(p jsonb) returns jsonb language plpgsql as $$
declare
  v enquiries.enquiries;
  v_no integer;
  v_row jsonb := p->'row';
begin
  -- Locks the counter, so two people registering at once take turns and a refused one uses no number.
  perform 1 from enquiries.enquiry_settings where id = 1 for update;
  select * into v from enquiries.enquiries where request_key = v_row->>'request_key';
  if found then return jsonb_build_object('id', v.id, 'no', v.no, 'repeated', true); end if;
  if coalesce(v_row->>'status', 'OPEN') = 'OPEN' then
    select * into v from enquiries.enquiries where phone = v_row->>'phone' and status = 'OPEN';
    if found then return jsonb_build_object('taken', true, 'id', v.id, 'no', v.no, 'owner', v.owner_id); end if;
  end if;
  update enquiries.enquiry_settings set next_no = next_no + 1 where id = 1 returning next_no - 1 into v_no;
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

-- { phone, dnc?, out?, except?, actor? }: what somebody asked about their number, on every enquiry it has.
create or replace function enquiries.enq_number_flags(p jsonb) returns jsonb language plpgsql as $$
declare v_owners text[];
begin
  if p->>'phone' like 'removed:%' then return '{}'::jsonb; end if;
  with changed as (
    update enquiries.enquiries set dnc = coalesce((p->>'dnc')::boolean, dnc), meta_out = coalesce((p->>'out')::boolean, meta_out), version = version + 1, updated_at = now()
    where phone = p->>'phone' and id is distinct from p->>'except'
      and (dnc is distinct from coalesce((p->>'dnc')::boolean, dnc) or meta_out is distinct from coalesce((p->>'out')::boolean, meta_out))
    returning id, owner_id),
  noted as (insert into enquiries.enquiry_events (enquiry_id, actor_id, action, detail) select id, p->>'actor',
      case when p ? 'dnc' then case when (p->>'dnc')::boolean then 'Asked not to be contacted' else 'Do not contact lifted' end
        else case when (p->>'out')::boolean then 'Kept out of Meta Ads' else 'Allowed in Meta Ads' end end, 'Changed for this number' from changed returning 1)
  select array_agg(distinct owner_id) into v_owners from changed, (select count(*) from noted) n;
  if v_owners is not null then perform enquiries.enq_touch(v_owners); end if;
  return '{}'::jsonb;
end $$;

-- { id, version, set, items?, events, actor } -> { version } or { conflict }. Only the columns named are written.
create or replace function enquiries.enq_save(p jsonb) returns jsonb language plpgsql as $$
declare
  v enquiries.enquiries;
  v_new enquiries.enquiries;
  v_cols text;
begin
  select * into v from enquiries.enquiries where id = p->>'id' and version = (p->>'version')::int for update;
  if not found then return jsonb_build_object('conflict', true); end if;
  v_new := jsonb_populate_record(v, p->'set');
  if v_new.status = 'OPEN' and v.phone like 'removed:%' then return jsonb_build_object('gone', true); end if;
  if v_new.status = 'OPEN' and v.status <> 'OPEN' and exists (select 1 from enquiries.enquiries o where o.phone = v_new.phone and o.status = 'OPEN' and o.id <> v.id) then
    return jsonb_build_object('taken', true);
  end if;
  if p ? 'keep_prior' then
    v_new.prior := jsonb_build_object('status', v.status, 'label', v.label, 'track', v.track, 'return_track', v.return_track, 'cycle_at', v.cycle_at, 'tries', v.tries, 'review', v.review, 'ask_loss', v.ask_loss);
  elsif p ? 'use_prior' and v.prior is not null then
    v_new := jsonb_populate_record(v_new, v.prior - 'status');
    v_new.prior := null;
  end if;
  v_new.version := v.version + 1;
  v_new.updated_at := now();
  -- A new follow-up time is a new thing to be told about, and no longer about old stock.
  if v_new.due_at is distinct from v.due_at or v_new.owner_id <> v.owner_id then v_new.alerted := '{}'::jsonb; end if;
  if v_new.owner_id <> v.owner_id then v_new.contact_saved_at := null; end if;
  if p ? 'contacted' then v_new.stock_back_at := null; end if;
  select string_agg(format('%1$I = ($1).%1$I', column_name), ', ') into v_cols
    from information_schema.columns where table_schema = 'enquiries' and table_name = 'enquiries' and column_name <> 'id';
  execute 'update enquiries.enquiries set ' || v_cols || ' where id = ($1).id' using v_new;
  if p ? 'items' then perform enquiries.enq_replace_items(v.id, p->'items'); end if;
  if p ? 'close_items' then
    update enquiries.enquiry_items set result = 'QUIET' where enquiry_id = v.id and result in ('ASKED', 'WAITING');
  end if;
  insert into enquiries.enquiry_events (enquiry_id, actor_id, action, detail, data)
  select v.id, p->>'actor', x->>0, coalesce(x->>1, ''), x->2 from jsonb_array_elements(p->'events') x;
  -- The opt-out every part of Meta Ads obeys, in the same step as the change itself, so neither can be left half done.
  if v_new.meta_out and not v.meta_out then
    insert into enquiries.meta_ad_opt_outs (phone_key, source_kind, source_id, opted_out_by) values (v.phone, 'lead', v.id, p->>'actor') on conflict (phone_key) do nothing;
  elsif v.meta_out and not v_new.meta_out then
    delete from enquiries.meta_ad_opt_outs where phone_key = v.phone;
  end if;
  if (v_new.dnc, v_new.meta_out) is distinct from (v.dnc, v.meta_out) then
    perform enquiries.enq_number_flags(jsonb_build_object('phone', v.phone, 'except', v.id, 'actor', p->>'actor')
      || case when v_new.dnc is distinct from v.dnc then jsonb_build_object('dnc', v_new.dnc) else '{}'::jsonb end
      || case when v_new.meta_out is distinct from v.meta_out then jsonb_build_object('out', v_new.meta_out) else '{}'::jsonb end);
  end if;
  perform enquiries.enq_touch(array[v.owner_id, v_new.owner_id]);
  return jsonb_build_object('version', v_new.version);
exception when unique_violation then
  return jsonb_build_object('taken', true);
end $$;

-- Every open enquiry of one person goes to another, all or nothing.
create or replace function enquiries.enq_handover(p jsonb) returns jsonb language plpgsql as $$
declare v_count integer;
begin
  if p ? 'count' then return (select jsonb_build_object('open', count(*) filter (where status = 'OPEN'), 'any', count(*)) from enquiries.enquiries
    where owner_id = p->>'from' or created_by = p->>'from' or sold_by = p->>'from' or exists (select 1 from enquiries.enquiry_events v where v.enquiry_id = enquiries.enquiries.id and v.actor_id = p->>'from')); end if;
  with moved as (
    update enquiries.enquiries set owner_id = p->>'to', assigned_at = now(), assigned_by = p->>'actor', contact_saved_at = null, alerted = '{}', version = version + 1, updated_at = now()
    where owner_id = p->>'from' and status = 'OPEN' returning id),
  noted as (
    insert into enquiries.enquiry_events (enquiry_id, actor_id, action, detail) select id, p->>'actor', 'Reassigned', 'Handed over when the previous person left' from moved returning 1)
  select count(*) into v_count from noted;
  if v_count > 0 then perform enquiries.enq_touch(array[p->>'from', p->>'to']); end if;
  return jsonb_build_object('moved', v_count);
end $$;

-- ------------------------------------------------------------------ the sale

-- { orders: [{ id, no, cart, phone, seller, value, at, lines: [{ p, c, s, q, n, k, cn, sn, r, cat }] }] }
-- Closes the enquiry each order came from. An order already counted is left alone, so it may be sent any number of times.
create or replace function enquiries.enq_orders(p jsonb) returns jsonb language plpgsql as $$
declare
  o jsonb;
  v enquiries.enquiries;
  v_done integer := 0;
begin
  for o in select * from jsonb_array_elements(p->'orders') loop
    continue when exists (select 1 from enquiries.enquiries where order_id = o->>'id');
    select * into v from enquiries.enquiries e
      where (e.cart_id = o->>'cart' or e.phone = o->>'phone') and e.status <> 'WON' and e.created_at <= greatest((o->>'at')::timestamptz, now() - interval '1 hour') + interval '10 minutes'
        and (e.status = 'OPEN' or e.closed_at > (o->>'at')::timestamptz - interval '90 days')
        -- A later enquiry is what the sale belongs to, won already or not: never an older loss behind it.
        and (e.status = 'OPEN' or e.cart_id = o->>'cart' or not exists (select 1 from enquiries.enquiries n where n.phone = e.phone and n.created_at > e.created_at and n.status <> 'FALSE'))
      order by (e.cart_id is not distinct from o->>'cart' and o->>'cart' is not null) desc, (e.status = 'OPEN') desc, e.created_at desc
      limit 1 for update;
    continue when not found;
    update enquiries.enquiry_items i set prior = coalesce(i.prior, i.result), prior_why = case when i.prior is null then i.why else i.prior_why end, result = 'BOUGHT', why = null
      where i.enquiry_id = v.id and exists (select 1 from jsonb_array_elements(o->'lines') l
        where l->>'p' = i.product_id and (i.colour_id is null or i.colour_id = l->>'c') and (i.size_id is null or i.size_id = l->>'s'));
    update enquiries.enquiry_items i set prior = i.result, prior_why = i.why,
        result = case when i.stock = 0 then 'CANT' else 'DIFFERENT' end, why = case when i.stock = 0 then 'Size sold out' end
      where i.enquiry_id = v.id and i.result in ('ASKED', 'WAITING', 'QUIET');
    insert into enquiries.enquiry_items (id, enquiry_id, position, product_id, colour_id, size_id, name, code, colour, size, category, price, stock, qty, result, from_order)
    select (o->>'id') || ':' || n, v.id, 100 + n::int, l->>'p', l->>'c', l->>'s', coalesce(l->>'n', ''), coalesce(l->>'k', ''), coalesce(l->>'cn', ''), coalesce(l->>'sn', ''),
        coalesce(l->>'cat', ''), (l->>'r')::int, null, coalesce((l->>'q')::int, 1), 'BOUGHT', true
      from jsonb_array_elements(o->'lines') with ordinality t(l, n)
      where not exists (select 1 from enquiries.enquiry_items i where i.enquiry_id = v.id and i.product_id = l->>'p' and (i.colour_id is null or i.colour_id = l->>'c') and (i.size_id is null or i.size_id = l->>'s'))
      on conflict (id) do nothing;
    update enquiries.enquiries set
        prior = jsonb_build_object('status', v.status, 'stage', v.stage, 'label', v.label, 'track', v.track, 'return_track', v.return_track, 'cycle_at', v.cycle_at, 'tries', v.tries, 'review', v.review, 'ftype', v.false_type),
        status = 'WON', stage = 6, order_id = o->>'id', order_no = o->>'no', won_at = coalesce((o->>'at')::timestamptz, now()), won_value = (o->>'value')::bigint, sold_by = o->>'seller',
        closed_at = now(), qualified_at = coalesce(qualified_at, now()), first_contact_at = coalesce(first_contact_at, now()), false_type = null,
        review = false, ask_loss = false, due_at = null, due_end = null, stock_back_at = null, version = version + 1, updated_at = now(),
        categories = case when categories = '{}' then coalesce((select array_agg(distinct l->>'cat') from jsonb_array_elements(o->'lines') l where coalesce(l->>'cat', '') <> ''), '{}') else categories end
      where id = v.id;
    insert into enquiries.enquiry_events (enquiry_id, actor_id, action, detail) values (v.id, o->>'seller', 'Won', 'Order ' || coalesce(o->>'no', '') || case when v.status <> 'OPEN' then ', after it was closed as ' || lower(v.status) else '' end);
    perform enquiries.enq_touch(array[v.owner_id]);
    v_done := v_done + 1;
  end loop;
  return jsonb_build_object('won', v_done);
end $$;

-- { orders: [ids], due_at, due_end, now }: the whole order was cancelled, so the enquiry is open again.
create or replace function enquiries.enq_cancelled(p jsonb) returns jsonb language plpgsql as $$
declare v enquiries.enquiries;
begin
  for v in select * from enquiries.enquiries where order_id = any (enquiries.enq_array(p->'orders')) and status = 'WON' for update loop
    update enquiries.enquiry_items set result = coalesce(prior, 'ASKED'), why = prior_why, prior = null, prior_why = null where enquiry_id = v.id and not from_order;
    delete from enquiries.enquiry_items where enquiry_id = v.id and from_order;
    if exists (select 1 from enquiries.enquiries o where o.phone = v.phone and o.status = 'OPEN') then
      update enquiries.enquiries set status = coalesce(nullif(v.prior->>'status', 'OPEN'), 'LOST'), false_type = v.prior->>'ftype', lost_detail = case when lost_reason is null then 'Order cancelled' else lost_detail end, lost_reason = coalesce(lost_reason, 'Other'), prior = null, order_id = null, order_no = null, won_at = null, won_value = null, version = version + 1 where id = v.id;
    else
      update enquiries.enquiries set status = 'OPEN', stage = greatest(2, least(5, coalesce((v.prior->>'stage')::int, 3))), order_id = null, order_no = null, won_at = null, won_value = null, sold_by = null,
        closed_at = null, cart_id = null, prior = null, track = 'scheduled', return_track = 'checkin', cycle_at = (p->>'due_at')::timestamptz, tries = '[]', due_at = (p->>'due_at')::timestamptz,
        due_end = (p->>'due_end')::timestamptz, alerted = '{}', lost_reason = null, lost_detail = null, version = version + 1, updated_at = now() where id = v.id;
    end if;
    insert into enquiries.enquiry_events (enquiry_id, action, detail) values (v.id, 'Order cancelled', coalesce(v.order_no, ''));
    perform enquiries.enq_touch(array[v.owner_id]);
  end loop;
  return '{}'::jsonb;
end $$;

-- { carts: [ids], due_at, due_end }: a cart was discarded without becoming an order.
create or replace function enquiries.enq_carts_gone(p jsonb) returns jsonb language plpgsql as $$
declare v_owners text[];
begin
  with gone as (
    update enquiries.enquiries set cart_id = null, ask_loss = true, due_at = (p->>'due_at')::timestamptz, due_end = (p->>'due_end')::timestamptz, version = version + 1, updated_at = now()
    where status = 'OPEN' and cart_id = any (enquiries.enq_array(p->'carts')) returning id, owner_id),
  noted as (insert into enquiries.enquiry_events (enquiry_id, action) select id, 'Cart dropped' from gone returning 1)
  select array_agg(distinct owner_id) into v_owners from gone, (select count(*) from noted) n;
  if v_owners is not null then perform enquiries.enq_touch(v_owners); end if;
  return '{}'::jsonb;
end $$;

-- { sizes: [[product, colour, size]], gone: [product ids] }: stock came back, or never will.
create or replace function enquiries.enq_restocked(p jsonb) returns jsonb language plpgsql as $$
declare v_rows jsonb; v_owners text[];
begin
  with back as (
    update enquiries.enquiries e set stock_back_at = now(), version = version + 1, updated_at = now()
    where e.status = 'OPEN' and not e.dnc and e.stock_back_at is null and exists (
      select 1 from enquiries.enquiry_items i where i.enquiry_id = e.id and i.result = 'WAITING' and (
        i.product_id = any (enquiries.enq_array(p->'gone'))
        or exists (select 1 from jsonb_array_elements(p->'sizes') s where s->>0 = i.product_id and (i.colour_id is null or i.colour_id = s->>1) and (i.size_id is null or i.size_id = s->>2))))
    returning e.id, e.no, e.owner_id),
  noted as (insert into enquiries.enquiry_events (enquiry_id, action) select id, 'Back in stock' from back returning 1)
  select jsonb_agg(jsonb_build_array(b.id, b.no, b.owner_id)), array_agg(distinct b.owner_id) into v_rows, v_owners from back b, (select count(*) from noted) n;
  if v_owners is not null then perform enquiries.enq_touch(v_owners); end if;
  return jsonb_build_object('rows', coalesce(v_rows, '[]'::jsonb));
end $$;

-- Orders cancelled whole whose enquiry still says it was won.
create or replace function enquiries.enq_missed_cancelled(p jsonb) returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(o.id), '[]'::jsonb) from enquiries.enquiries e join shop.orders o on o.id = e.order_id where e.status = 'WON' and o.status = 'CANCELLED';
$$;

-- Recent orders that match an enquiry still not won: what a server restart may have missed.
create or replace function enquiries.enq_missed_orders(p jsonb) returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(o.data), '[]'::jsonb) from shop.orders o
  where o.created_at > now() - interval '3 days' and o.status <> 'CANCELLED'
    and not exists (select 1 from enquiries.enquiries w where w.order_id = o.id)
    and coalesce(o.data->>'exchangeForReturnId', o.data->>'exchangeRequestId') is null
    and exists (select 1 from enquiries.enquiries e where (e.phone = o.customer_phone or e.cart_id = o.data->>'cartId') and e.status = 'OPEN' and e.created_at <= o.created_at);
$$;

-- ------------------------------------------------------------------ alerts pushed to phones

-- { now, part_start, part_end, part } -> what to push now. Marks each as pushed first, so it is never pushed twice.
create or replace function enquiries.enq_alerts_due(p jsonb) returns jsonb language plpgsql as $$
declare v_now timestamptz := (p->>'now')::timestamptz; v_one jsonb; v_sum jsonb := '[]'::jsonb;
begin
  -- One run at a time: a second, started before the first has finished, then sees what it marked.
  perform 1 from enquiries.enquiry_settings where id = 1 for update;
  with cand as (
    select e.id, e.no, e.owner_id, k.kind from enquiries.enquiries e cross join lateral (
      select 'new' kind where e.track = 'new' and e.first_contact_at is null and e.due_at <= v_now - interval '10 minutes' and e.due_end > v_now - interval '1 day'
      union all select 'uncalled' where e.track = 'new' and e.first_contact_at is null and e.due_at <= v_now - interval '30 minutes' and e.due_end > v_now - interval '1 day'
      union all select 'ready' where e.track = 'ready' and e.due_end <= v_now - interval '1 day' and e.due_end > v_now - interval '4 days'
      union all select 'review' where e.review
    ) k where e.status = 'OPEN' and not e.dnc and not (e.alerted ? k.kind)),
  marked as (
    update enquiries.enquiries e set alerted = e.alerted || c.kinds from (select id, jsonb_object_agg(kind, true) kinds from cand group by id) c where e.id = c.id returning e.id)
  select coalesce(jsonb_agg(jsonb_build_array(c.kind, c.id, c.no, c.owner_id)), '[]'::jsonb) into v_one from cand c join marked m on m.id = c.id;
  -- One summary each at the start of a part of the day, remembered in the settings row.
  if p ? 'part' then
    update enquiries.enquiry_settings set data = data || jsonb_build_object('lastSummary', p->>'part') where id = 1 and data->>'lastSummary' is distinct from p->>'part';
    if found then
      select coalesce(jsonb_agg(jsonb_build_array(owner_id, n, o)), '[]'::jsonb) into v_sum from (
        select owner_id, count(*) n, count(*) filter (where due_end <= v_now) o from enquiries.enquiries
        where status = 'OPEN' and not dnc and due_at < (p->>'part_end')::timestamptz group by owner_id) s;
    end if;
  end if;
  return jsonb_build_object('alerts', v_one, 'summaries', v_sum);
end $$;

-- Closed enquiries older than { before } lose the number, the name and what anyone typed. What happened, and when, stays.
create or replace function enquiries.enq_forget(p jsonb) returns jsonb language plpgsql as $$
declare v_ids text[];
begin
  if p ? 'count' then
    return (select jsonb_build_object('count', count(*)) from enquiries.enquiries where status <> 'OPEN' and closed_at < (p->>'before')::timestamptz and phone not like 'removed:%');
  end if;
  with old as (
    update enquiries.enquiries set phone = 'removed:' || id, name = '', lost_note = null, want_price = null, prior = null, meta_out = true, version = version + 1, updated_at = now()
    where id in (select id from enquiries.enquiries where status <> 'OPEN' and closed_at < (p->>'before')::timestamptz and phone not like 'removed:%' limit 2000) returning id)
  select coalesce(array_agg(id), '{}') into v_ids from old;
  -- What anyone typed may hold a name or a number. What happened, and when, stays.
  update enquiries.enquiry_events set detail = '', data = null where enquiry_id = any (v_ids) and action <> 'Won';
  return jsonb_build_object('count', cardinality(v_ids));
end $$;

-- ------------------------------------------------------------------ products asked for

-- { cart, phone, pieces: [{...}] }: a checkout was stopped because pieces had gone. Only ever a suggestion.
create or replace function enquiries.enq_short(p jsonb) returns jsonb language plpgsql as $$
declare v enquiries.enquiries; x jsonb; v_hit boolean := false; v_new boolean;
begin
  select * into v from enquiries.enquiries where status = 'OPEN' and (cart_id = p->>'cart' or (phone = p->>'phone' and (p->>'owner' is null or owner_id = p->>'owner'))) order by (cart_id is not distinct from p->>'cart') desc limit 1 for update;
  if not found then return '{}'::jsonb; end if;
  for x in select * from jsonb_array_elements(p->'pieces') loop
    update enquiries.enquiry_items set suggest = coalesce(x->>'suggest', 'Sold out before they paid') where enquiry_id = v.id and suggest is null and result in ('ASKED', 'WAITING')
      and product_id = x->>'product_id' and (colour_id is null or colour_id = x->>'colour_id') and (size_id is null or size_id = x->>'size_id');
    v_new := found;
    if not found and not exists (select 1 from enquiries.enquiry_items where enquiry_id = v.id and product_id = x->>'product_id' and (colour_id is null or colour_id = x->>'colour_id') and (size_id is null or size_id = x->>'size_id'))
      and (select count(*) from enquiries.enquiry_items where enquiry_id = v.id) < 30 then
      insert into enquiries.enquiry_items (id, enquiry_id, position, product_id, colour_id, size_id, name, code, colour, size, category, price, stock, qty, suggest)
      values (gen_random_uuid()::text, v.id, 50, x->>'product_id', x->>'colour_id', x->>'size_id', x->>'name', coalesce(x->>'code', ''), coalesce(x->>'colour', ''), coalesce(x->>'size', ''), coalesce(x->>'category', ''), (x->>'price')::int, (x->>'stock')::int, coalesce((x->>'qty')::int, 1), coalesce(x->>'suggest', 'Sold out before they paid'));
      v_new := true;
    end if;
    v_hit := v_hit or v_new;
  end loop;
  if v_hit then
    update enquiries.enquiries set version = version + 1, updated_at = now() where id = v.id;
    insert into enquiries.enquiry_events (enquiry_id, actor_id, action) values (v.id, p->>'actor', 'Sold out at checkout');
    perform enquiries.enq_touch(array[v.owner_id]);
  end if;
  return jsonb_build_object('noted', v_hit);
end $$;

-- { product, since } -> how many people asked for one product, and could not get it.
create or replace function enquiries.enq_asked(p jsonb) returns jsonb language sql stable as $$
  select jsonb_build_array(count(distinct e.phone), count(distinct e.phone) filter (where i.result = 'CANT'), count(distinct e.phone) filter (where i.result = 'WAITING' and e.status = 'OPEN'))
  from enquiries.enquiry_items i join enquiries.enquiries e on e.id = i.enquiry_id
  where i.product_id = p->>'product' and not i.from_order and i.asked_at >= (p->>'since')::timestamptz and e.status <> 'FALSE';
$$;

-- { name, category, to: { product_id?, name, code, category } }: things that are not in the catalogue, matched to a
-- product or given one shared name. The words first used stay in each enquiry's history.
create or replace function enquiries.enq_match(p jsonb) returns jsonb language plpgsql as $$
declare v_count integer; v_owners text[];
begin
  with hit as (
    update enquiries.enquiry_items i set product_id = p->'to'->>'product_id', name = p->'to'->>'name', code = coalesce(p->'to'->>'code', ''), category = coalesce(p->'to'->>'category', i.category)
    from enquiries.enquiry_items o where o.id = i.id and i.product_id is null and not i.from_order and lower(i.name) = lower(p->>'name') and i.category = p->>'category'
    returning i.enquiry_id, o.name was),
  moved as (update enquiries.enquiries e set version = version + 1, updated_at = now() where id in (select enquiry_id from hit) returning e.owner_id),
  noted as (insert into enquiries.enquiry_events (enquiry_id, actor_id, action, detail) select enquiry_id, p->>'actor', 'Product matched', was || ' → ' || (p->'to'->>'name') from hit returning 1)
  select (select count(*) from hit), (select array_agg(distinct owner_id) from moved) into v_count, v_owners from (select count(*) from noted) n;
  perform enquiries.enq_touch(coalesce(v_owners, '{}'));
  return jsonb_build_object('matched', v_count);
end $$;

-- ------------------------------------------------------------------ the report

-- { tab, from, to, owner?, category?, source?, money } -> only that tab's finished figures.
create or replace function enquiries.enq_report(p jsonb) returns jsonb language plpgsql stable as $$
declare v_out jsonb;
begin
  with base as materialized (
    select e.*, exists (select 1 from enquiries.enquiry_items i where i.enquiry_id = e.id and not i.from_order) has_item from enquiries.enquiries e
    where e.created_at >= (p->>'from')::timestamptz and e.created_at < (p->>'to')::timestamptz
      and (p->>'owner' is null or e.owner_id = p->>'owner') and (p->>'category' is null or p->>'category' = any (e.categories)) and (p->>'source' is null or e.source = p->>'source')),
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

-- The enquiries behind one figure of the report: { from, to, owner?, category?, source?, kind, a?, b?, c?, offset, limit, phones }.
create or replace function enquiries.enq_report_rows(p jsonb) returns jsonb language sql stable as $$
  with hit as materialized (
    select e.* from enquiries.enquiries e
    where e.created_at >= (p->>'from')::timestamptz and e.created_at < (p->>'to')::timestamptz
      and (p->>'owner' is null or e.owner_id = p->>'owner') and (p->>'category' is null or p->>'category' = any (e.categories)) and (p->>'source' is null or e.source = p->>'source')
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

-- ------------------------------------------------------------------ customer lists for Meta

-- Who should be in one list now. Children's details never decide it: no size or age is read.
create or replace function enquiries.enq_audience_people(p_id text, p_blocked text[]) returns table (phone_hash text) language plpgsql stable as $$
declare a enquiries.enquiry_audiences;
begin
  select * into a from enquiries.enquiry_audiences where id = p_id;
  return query
  with blocked as (
    select unnest(p_blocked) phone union select e.phone from enquiries.enquiries e where e.dnc or e.meta_out
    union select o.phone_key from enquiries.meta_ad_opt_outs o),
  buyers as (
    -- A fully returned or cancelled order is not a purchase.
    select o.customer_phone phone, c.cat, o.created_at from shop.orders o
      cross join lateral jsonb_array_elements(coalesce(o.data->'lines', '[]')) l
      left join shop.products pr on pr.id = l->>'productId'
      cross join lateral jsonb_array_elements_text(coalesce(case when jsonb_typeof(l->'categories') = 'array' then l->'categories' end, pr.data->'categories', '[]')) c(cat)
    where a.kind in ('QUALIFIED', 'BUYERS', 'BEST') and o.created_at > now() - interval '365 days' and l->>'status' not in ('CANCELLED', 'RETURNED') and c.cat = any (a.categories)),
  qualified as (
    select e.phone, e.qualified_at from enquiries.enquiries e
    where a.kind in ('QUALIFIED', 'BEST') and e.qualified_at is not null and e.status in ('OPEN', 'LOST', 'WON') and e.categories && a.categories),
  people as (
    select q.phone from qualified q where a.kind = 'QUALIFIED' and q.qualified_at > now() - interval '90 days'
      and not exists (select 1 from buyers b where b.phone = q.phone and b.created_at >= q.qualified_at - interval '1 day')
    union select b.phone from buyers b where a.kind in ('BUYERS', 'BEST')
    union select q.phone from qualified q where a.kind = 'BEST' and q.qualified_at > now() - interval '365 days'
    union select e.phone from enquiries.enquiries e where a.kind = 'CONSIDERING' and e.status = 'LOST' and e.lost_reason in ('Price', 'Payment') and e.closed_at > now() - interval '60 days'
      and (a.categories = '{}' or e.categories && a.categories)
    union select e.phone from enquiries.enquiries e where a.kind = 'SIZE' and ((e.status = 'LOST' and e.lost_reason = 'Stock') or (e.status in ('OPEN', 'LOST') and exists (
        select 1 from enquiries.enquiry_items i where i.enquiry_id = e.id and i.result in ('CANT', 'WAITING') and i.product_id is not null)))
      and coalesce(e.closed_at, e.created_at) > now() - interval '60 days' and (a.categories = '{}' or e.categories && a.categories)
    union select o.customer_phone from shop.orders o where a.kind = 'RECENT' and o.created_at > now() - interval '30 days' and o.status <> 'CANCELLED'
    -- A wrong number belongs to somebody who never wrote to the shop, so it is never sent.
    union select e.phone from enquiries.enquiries e where a.kind = 'FALSE' and e.status = 'FALSE' and e.false_type in ('Spam or bot', 'Fake or prank', 'Clicked by mistake') and e.closed_at > now() - interval '180 days')
  select distinct enquiries.enq_phone_hash(x.phone) from people x
  where enquiries.enq_phone_hash(x.phone) is not null and not exists (select 1 from blocked b where b.phone = x.phone)
    and (a.kind = 'FALSE' or not exists (select 1 from enquiries.enquiries f where f.phone = x.phone and f.status = 'FALSE' and f.false_type = 'Wrong number'));
end $$;

-- { id, blocked } -> only the differences from what Meta already has, 5,000 at a time.
create or replace function enquiries.enq_audience_diff(p jsonb) returns jsonb language sql stable as $$
  with want as materialized (select phone_hash from enquiries.enq_audience_people(p->>'id', enquiries.enq_array(p->'blocked'))),
  have as materialized (select phone_hash from enquiries.enquiry_audience_members where audience_id = p->>'id')
  select jsonb_build_object('want', (select count(*) from want), 'have', (select count(*) from have),
    'removing', (select count(*) from have h where not exists (select 1 from want w where w.phone_hash = h.phone_hash)),
    'add', coalesce((select jsonb_agg(phone_hash) from (select w.phone_hash from want w where not exists (select 1 from have h where h.phone_hash = w.phone_hash) limit 5000) t), '[]'),
    'remove', coalesce((select jsonb_agg(phone_hash) from (select h.phone_hash from have h where not exists (select 1 from want w where w.phone_hash = h.phone_hash) limit 5000) t), '[]'));
$$;

-- { id, blocked } -> people in a list in Meta now who must not be, whatever else the list is waiting for.
create or replace function enquiries.enq_audience_blocked(p jsonb) returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(m.phone_hash), '[]'::jsonb) from enquiries.enquiry_audience_members m where m.audience_id = p->>'id' and m.phone_hash in (
    select enquiries.enq_phone_hash(b.phone) from (
      select unnest(enquiries.enq_array(p->'blocked')) phone union select phone_key from enquiries.meta_ad_opt_outs
      union select e.phone from enquiries.enquiries e where e.dnc or e.meta_out) b);
$$;

create or replace function enquiries.enq_audience_members(p jsonb) returns jsonb language plpgsql as $$
begin
  if p ? 'add' then insert into enquiries.enquiry_audience_members (audience_id, phone_hash) select p->>'id', x from jsonb_array_elements_text(p->'add') x on conflict do nothing; end if;
  if p ? 'remove' then delete from enquiries.enquiry_audience_members where audience_id = p->>'id' and phone_hash = any (enquiries.enq_array(p->'remove')); end if;
  return '{}'::jsonb;
end $$;

create or replace function enquiries.enq_audiences(p jsonb) returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(jsonb_strip_nulls(to_jsonb(a) - 'updated_at') || jsonb_build_object('categories', to_jsonb(a.categories)) order by array_position(array['QUALIFIED','BUYERS','BEST','CONSIDERING','SIZE','RECENT','FALSE'], a.kind), a.label), '[]'::jsonb)
  from enquiries.enquiry_audiences a where p->>'id' is null or a.id = p->>'id';
$$;

create or replace function enquiries.enq_audience_save(p jsonb) returns jsonb language plpgsql as $$
begin
  if p ? 'reset' then
    delete from enquiries.enquiry_audience_members where true;
    update enquiries.enquiry_audiences set meta_id = null, lookalike_id = null, people = 0, synced_at = null, attempted_at = null, failed = false, note = null, needs_confirm = false, claimed_at = null, updated_at = now() where true;
    return '{}'::jsonb;
  end if;
  if p ? 'claim' then
    update enquiries.enquiry_audiences set claimed_at = now(), updated_at = now() where id = p->>'id' and (claimed_at is null or claimed_at < now() - interval '10 minutes');
    return jsonb_build_object('claimed', found);
  end if;
  if p ? 'add' then
    insert into enquiries.enquiry_audiences (id, kind, label, categories) select x->>'id', x->>'kind', x->>'label', enquiries.enq_array(x->'categories') from jsonb_array_elements(p->'add') x on conflict do nothing;
    return enquiries.enq_audiences('{}');
  end if;
  update enquiries.enquiry_audiences a set
      enabled = coalesce((p->'set'->>'enabled')::boolean, a.enabled),
      categories = case when p->'set' ? 'categories' then enquiries.enq_array(p->'set'->'categories') else a.categories end,
      meta_id = coalesce(p->'set'->>'meta_id', a.meta_id), lookalike_id = coalesce(p->'set'->>'lookalike_id', a.lookalike_id),
      people = coalesce((p->'set'->>'people')::int, a.people), failed = coalesce((p->'set'->>'failed')::boolean, a.failed),
      note = case when p->'set' ? 'note' then p->'set'->>'note' else a.note end,
      needs_confirm = coalesce((p->'set'->>'needs_confirm')::boolean, a.needs_confirm),
      attempted_at = case when p ? 'done' then now() else a.attempted_at end,
      synced_at = case when p->>'done' = 'ok' then now() else a.synced_at end,
      claimed_at = case when p ? 'done' then null else a.claimed_at end,
      updated_at = now()
    where a.id = p->>'id';
  return enquiries.enq_audiences(jsonb_build_object('id', p->>'id'));
end $$;
