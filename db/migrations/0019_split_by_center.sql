-- One table per institution, and inside it one table per center (8 Dec 2026, design option A in
-- docs/plan-database-structure.md). The app still reads and writes the same table names; Postgres keeps each one as a
-- tree of partitions and sends every row to its institution's, then its center's, own table:
--
--   enquiries.enquiries            → enquiries.enquiries_i_<institution>  → enquiries.enquiries_c_<center>
--   enquiries.enquiry_items_parts  → items_i_…     → items_c_…       (read and written through the view enquiries.enquiry_items)
--   enquiries.enquiry_events_parts → events_i_…    → events_c_…      (through the view enquiries.enquiry_events)
--   sales.purchases                → purchases_i_… → purchases_c_…
--   sales.center_customers   (new) → center_customers_i_… → center_customers_c_…
--   sales.meta_list_members        → list_members_i_… → list_members_c_…
--   audience.people          (new) → people_i_…    → people_c_…
--   sales.customers                → customers_i_…  (one person per phone per institution, so split by institution only)
--
-- A new center's tables are made in the same step that saves the center (org.make_center_tables, run by a trigger on
-- org.centers). The previous single tables are kept, read-only to nobody but the owner, in the schema `retired` until a
-- later migration removes them.

create schema if not exists retired;
create schema if not exists audience;

-- ------------------------------------------------------------------ 1. every enquiry gets a center
-- Enquiries registered before there were centers have none. They go to a center their owner works at, else the first
-- center of the owner's institution, else the first center there is; each takes that center's next number.
do $$
declare r record; v_center text; v_no integer; v_old integer;
begin
  for r in select id, owner_id, no from enquiries.enquiries where center_id is null order by no loop
    v_center := coalesce(
      (select s.center_id from org.staff_centers s join org.centers c on c.id = s.center_id where s.user_id::text = r.owner_id order by c.deleted_at nulls first, s.added_at limit 1),
      (select c.id from org.centers c join accounts.users u on u.institution_id = c.institution_id where u.id::text = r.owner_id order by c.deleted_at nulls first, c.created_at limit 1),
      (select c.id from org.centers c order by c.deleted_at nulls first, c.created_at limit 1));
    if v_center is null then raise exception 'Enquiry % has no center and there is no center to give it. Add a center first.', r.id; end if;
    v_no := enquiries.enq_next_no(v_center);
    update enquiries.enquiries set center_id = v_center, no = v_no where id = r.id;
    insert into enquiries.enquiry_events (enquiry_id, actor_id, action, detail)
    values (r.id, null, 'Center set', 'Registered before centers existed; now at ' || (select name from org.centers where id = v_center)),
           (r.id, null, 'Number changed', 'Was ENQ' || lpad(r.no::text, greatest(4, length(r.no::text)), '0') || ', now ENQ' || lpad(v_no::text, greatest(4, length(v_no::text)), '0'));
  end loop;
end $$;

-- ------------------------------------------------------------------ 2. the single tables step aside
-- Links from tables that stay (alert dismissals) to tables that move would follow them into `retired`: dropped here.
do $$
declare r record;
begin
  for r in
    select c.conname, c.conrelid::regclass t from pg_constraint c
    where c.contype = 'f'
      and c.confrelid in ('enquiries.enquiries'::regclass, 'enquiries.enquiry_items'::regclass, 'enquiries.enquiry_events'::regclass,
                          'sales.customers'::regclass, 'sales.purchases'::regclass, 'sales.meta_list_members'::regclass)
      and c.conrelid not in ('enquiries.enquiries'::regclass, 'enquiries.enquiry_items'::regclass, 'enquiries.enquiry_events'::regclass,
                             'sales.customers'::regclass, 'sales.purchases'::regclass, 'sales.meta_list_members'::regclass)
  loop
    execute format('alter table %s drop constraint %I', r.t, r.conname);
  end loop;
end $$;

alter table enquiries.enquiries set schema retired;
alter table enquiries.enquiry_items set schema retired;
alter table enquiries.enquiry_events set schema retired;
alter table sales.customers set schema retired;
alter table sales.purchases set schema retired;
alter table sales.meta_list_members set schema retired;
drop trigger if exists enquiries_alerts_reset on retired.enquiries;
-- Its argument followed the table; it is made again below for the new one.
drop function if exists enquiries.enq_row(retired.enquiries);

-- ------------------------------------------------------------------ 3. the split tables
-- Every unique rule includes the institution and center (Postgres needs that); what must be unique across all of them
-- is kept so in enq_create (under the registration lock) and in enquiries.open_phones below.

create table enquiries.enquiries (
  like retired.enquiries including defaults including constraints,
  institution_id text not null,
  primary key (id, institution_id, center_id),
  foreign key (center_id) references org.centers (id),
  foreign key (institution_id) references org.institutions (id)
) partition by list (institution_id);
create unique index enquiries_center_no_idx on enquiries.enquiries (center_id, no, institution_id);
create unique index enquiries_request_key_idx on enquiries.enquiries (request_key, institution_id, center_id);
create unique index enquiries_order_idx on enquiries.enquiries (order_id, institution_id, center_id);
create index enquiries_contact_unsaved_idx on enquiries.enquiries (owner_id, created_at desc) where contact_saved_at is null and status in ('OPEN', 'WON');
create index enquiries_owner_due_idx on enquiries.enquiries (owner_id, due_at) where status = 'OPEN';
create index enquiries_due_idx on enquiries.enquiries (due_at) where status = 'OPEN';
create index enquiries_created_idx on enquiries.enquiries (created_at desc);
create index enquiries_phone_idx on enquiries.enquiries (phone);
create index enquiries_cart_idx on enquiries.enquiries (cart_id) where cart_id is not null;

create table enquiries.enquiry_items_parts (
  like retired.enquiry_items including defaults including constraints,
  institution_id text not null,
  center_id text not null,
  primary key (id, institution_id, center_id),
  -- An enquiry transferred to another center takes its items with it.
  foreign key (enquiry_id, institution_id, center_id) references enquiries.enquiries (id, institution_id, center_id) on update cascade on delete restrict
) partition by list (institution_id);
create index enquiry_items_enquiry_idx on enquiries.enquiry_items_parts (enquiry_id, position);
create index enquiry_items_product_idx on enquiries.enquiry_items_parts (product_id, asked_at);
create index enquiry_items_waiting_idx on enquiries.enquiry_items_parts (product_id) where result = 'WAITING';

create sequence enquiries.enquiry_events_seq;
create table enquiries.enquiry_events_parts (
  id bigint not null default nextval('enquiries.enquiry_events_seq'),
  enquiry_id text not null,
  at timestamptz not null default now(),
  actor_id text,
  action text not null,
  detail text not null default '',
  data jsonb,
  institution_id text not null,
  center_id text not null,
  primary key (id, institution_id, center_id),
  foreign key (enquiry_id, institution_id, center_id) references enquiries.enquiries (id, institution_id, center_id) on update cascade on delete restrict
) partition by list (institution_id);
alter sequence enquiries.enquiry_events_seq owned by enquiries.enquiry_events_parts.id;
create index enquiry_events_actor_idx on enquiries.enquiry_events_parts (actor_id);
create index enquiry_events_enquiry_idx on enquiries.enquiry_events_parts (enquiry_id, id desc);

create table sales.customers (
  like retired.customers including defaults including constraints,
  primary key (id, institution_id),
  foreign key (institution_id) references org.institutions (id) on delete cascade
) partition by list (institution_id);
create unique index uq_customers_phone on sales.customers (institution_id, phone);

create table sales.purchases (
  like retired.purchases including defaults including constraints,
  institution_id text not null,
  primary key (id, institution_id, center_id),
  foreign key (customer_id, institution_id) references sales.customers (id, institution_id) on delete cascade,
  foreign key (center_id) references org.centers (id),
  foreign key (sold_by) references accounts.users (id)
) partition by list (institution_id);
create unique index uq_purchases_enquiry on sales.purchases (enquiry_id, institution_id, center_id);
create unique index uq_purchases_import on sales.purchases (center_id, import_key, institution_id);
create index idx_purchases_center on sales.purchases (center_id, bought_at);
create index idx_purchases_customer on sales.purchases (customer_id);
create index idx_purchases_sold_by on sales.purchases (sold_by);

create table sales.meta_list_members (
  list_id text not null references sales.meta_lists (id) on delete cascade,
  phone_hash text not null,
  value bigint,
  institution_id text not null,
  center_id text not null,
  primary key (list_id, phone_hash, institution_id, center_id)
) partition by list (institution_id);

-- The customer as one center sees them, kept up to date from purchases (sales.refresh_center_customer). spend_12m
-- also moves with time alone, so the daily job refreshes it (sales.refresh_spend_12m).
create table sales.center_customers (
  institution_id text not null,
  center_id text not null,
  customer_id text not null,
  first_bought_at timestamptz not null,
  last_bought_at timestamptz not null,
  visits integer not null,
  lifetime bigint not null,
  spend_12m bigint not null,
  categories text[] not null default '{}',
  updated_at timestamptz not null default now(),
  primary key (customer_id, institution_id, center_id),
  foreign key (customer_id, institution_id) references sales.customers (id, institution_id) on delete cascade
) partition by list (institution_id);
create index idx_center_customers_spend on sales.center_customers (spend_12m desc, last_bought_at desc);

-- Everyone a center knows, enquired or bought, ready for Meta: scrambled phone and country only, no names or numbers.
-- Kept up to date from enquiries, center customers and the opt-out list (audience.refresh_person).
create table audience.people (
  institution_id text not null,
  center_id text not null,
  phone_hash text not null,
  country_hash text,
  enquiries integer not null default 0,
  first_enquiry_at timestamptz,
  last_enquiry_at timestamptz,
  last_status text,
  last_source text,
  enquiry_categories text[] not null default '{}',
  visits integer not null default 0,
  first_bought_at timestamptz,
  last_bought_at timestamptz,
  lifetime bigint not null default 0,
  spend_12m bigint not null default 0,
  bought_categories text[] not null default '{}',
  -- Do-not-contact or kept out of Meta, on any enquiry or the opt-out list: never sent to Meta.
  opted_out boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (phone_hash, institution_id, center_id)
) partition by list (institution_id);
create index idx_people_spend on audience.people (spend_12m) where spend_12m > 0 and not opted_out;
create index idx_people_updated on audience.people (updated_at);

-- Items and history are read and written through views with their old names, so every enquiries function keeps
-- working; a new row takes its institution and center from its enquiry.
create view enquiries.enquiry_items with (security_invoker = true) as select * from enquiries.enquiry_items_parts;
create view enquiries.enquiry_events with (security_invoker = true) as select * from enquiries.enquiry_events_parts;
do $$
declare c record;
begin
  for c in select table_name, column_name, column_default from information_schema.columns
    where table_schema = 'enquiries' and table_name in ('enquiry_items_parts', 'enquiry_events_parts') and column_default is not null
  loop
    execute format('alter view enquiries.%I alter column %I set default %s', replace(c.table_name, '_parts', ''), c.column_name, c.column_default);
  end loop;
end $$;

create or replace function enquiries.enq_items_route() returns trigger language plpgsql as $$
begin
  if new.institution_id is null or new.center_id is null then
    select e.institution_id, e.center_id into new.institution_id, new.center_id from enquiries.enquiries e where e.id = new.enquiry_id;
  end if;
  insert into enquiries.enquiry_items_parts values (new.*);
  return new;
end $$;
create trigger enquiry_items_route instead of insert on enquiries.enquiry_items for each row execute function enquiries.enq_items_route();

create or replace function enquiries.enq_events_route() returns trigger language plpgsql as $$
begin
  if new.institution_id is null or new.center_id is null then
    select e.institution_id, e.center_id into new.institution_id, new.center_id from enquiries.enquiries e where e.id = new.enquiry_id;
  end if;
  insert into enquiries.enquiry_events_parts values (new.*);
  return new;
end $$;
create trigger enquiry_events_route instead of insert on enquiries.enquiry_events for each row execute function enquiries.enq_events_route();

-- ------------------------------------------------------------------ 4. a center's own tables
-- Run as the database owner: the app's own login may not make tables. It only ever makes the tables of a center that
-- exists, named from hashes of the ids (never from text anyone typed), each locked like every other table.
create or replace function org.make_center_tables(p_center text) returns void
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  v_inst text;
  t record;
  v_parent text;
  v_name text;
  v_role text;
begin
  select institution_id into v_inst from org.centers where id = p_center;
  if v_inst is null then raise exception 'No such center: %', p_center; end if;
  for t in select * from (values
      ('enquiries', 'enquiries', 'enquiries', true), ('enquiries', 'enquiry_items_parts', 'items', true),
      ('enquiries', 'enquiry_events_parts', 'events', true), ('sales', 'customers', 'customers', false),
      ('sales', 'purchases', 'purchases', true), ('sales', 'center_customers', 'center_customers', true),
      ('sales', 'meta_list_members', 'list_members', true), ('audience', 'people', 'people', true)) x(sch, tbl, short, per_center)
  loop
    v_parent := t.short || '_i_' || left(md5(v_inst), 10);
    if to_regclass(format('%I.%I', t.sch, v_parent)) is null then
      if t.per_center then
        execute format('create table %I.%I partition of %I.%I for values in (%L) partition by list (center_id)', t.sch, v_parent, t.sch, t.tbl, v_inst);
      else
        execute format('create table %I.%I partition of %I.%I for values in (%L)', t.sch, v_parent, t.sch, t.tbl, v_inst);
      end if;
      execute format('comment on table %I.%I is %L', t.sch, v_parent, 'Institution ' || v_inst);
      v_name := v_parent;
      -- Locked as db/lock-data-api.sql locks every table.
      execute format('alter table %I.%I enable row level security', t.sch, v_name);
      if exists (select 1 from pg_roles where rolname = 'arex_meta_management_app') then
        execute format('create policy app_rows on %I.%I for all to arex_meta_management_app using (true) with check (true)', t.sch, v_name);
        execute format('grant select, insert, update, delete on %I.%I to arex_meta_management_app', t.sch, v_name);
      end if;
      foreach v_role in array array['anon', 'authenticated', 'service_role'] loop
        if exists (select 1 from pg_roles where rolname = v_role) then execute format('revoke all on %I.%I from %I', t.sch, v_name, v_role); end if;
      end loop;
    end if;
    continue when not t.per_center;
    v_name := t.short || '_c_' || left(md5(p_center), 10);
    if to_regclass(format('%I.%I', t.sch, v_name)) is null then
      execute format('create table %I.%I partition of %I.%I for values in (%L)', t.sch, v_name, t.sch, v_parent, p_center);
      execute format('comment on table %I.%I is %L', t.sch, v_name, 'Center ' || p_center || ' of institution ' || v_inst);
      execute format('alter table %I.%I enable row level security', t.sch, v_name);
      if exists (select 1 from pg_roles where rolname = 'arex_meta_management_app') then
        execute format('create policy app_rows on %I.%I for all to arex_meta_management_app using (true) with check (true)', t.sch, v_name);
        execute format('grant select, insert, update, delete on %I.%I to arex_meta_management_app', t.sch, v_name);
      end if;
      foreach v_role in array array['anon', 'authenticated', 'service_role'] loop
        if exists (select 1 from pg_roles where rolname = v_role) then execute format('revoke all on %I.%I from %I', t.sch, v_name, v_role); end if;
      end loop;
    end if;
  end loop;
end $$;

create or replace function org.center_tables_on_insert() returns trigger
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  perform org.make_center_tables(new.id);
  return null;
end $$;
create trigger centers_make_tables after insert on org.centers for each row execute function org.center_tables_on_insert();

-- A center's rows live inside its institution's tables, so a center never moves to another institution.
create or replace function org.center_keeps_institution() returns trigger language plpgsql as $$
begin
  if new.institution_id is distinct from old.institution_id then raise exception 'A center cannot move to another institution.'; end if;
  return new;
end $$;
create trigger centers_keep_institution before update of institution_id on org.centers for each row execute function org.center_keeps_institution();

-- Every center, deleted ones too (their rows stay for past sales).
select org.make_center_tables(id) from org.centers;

-- ------------------------------------------------------------------ 5. the rows move across
insert into sales.customers select * from retired.customers;
insert into sales.purchases select p.*, c.institution_id from retired.purchases p join org.centers c on c.id = p.center_id;
insert into enquiries.enquiries select e.*, c.institution_id from retired.enquiries e join org.centers c on c.id = e.center_id;
insert into enquiries.enquiry_items_parts select i.*, e.institution_id, e.center_id from retired.enquiry_items i join enquiries.enquiries e on e.id = i.enquiry_id;
insert into enquiries.enquiry_events_parts (id, enquiry_id, at, actor_id, action, detail, data, institution_id, center_id)
  select v.id, v.enquiry_id, v.at, v.actor_id, v.action, v.detail, v.data, e.institution_id, e.center_id from retired.enquiry_events v join enquiries.enquiries e on e.id = v.enquiry_id;
select setval('enquiries.enquiry_events_seq', coalesce((select max(id) from enquiries.enquiry_events_parts), 0) + 1, false);
insert into sales.meta_list_members select m.list_id, m.phone_hash, m.value, c.institution_id, c.id
  from retired.meta_list_members m join sales.meta_lists l on l.id = m.list_id join org.centers c on c.id = l.center_id;

-- Nothing was lost on the way.
do $$
begin
  if (select count(*) from retired.enquiries) <> (select count(*) from enquiries.enquiries)
    or (select count(*) from retired.enquiry_items) <> (select count(*) from enquiries.enquiry_items_parts)
    or (select count(*) from retired.enquiry_events) <> (select count(*) from enquiries.enquiry_events_parts)
    or (select count(*) from retired.customers) <> (select count(*) from sales.customers)
    or (select count(*) from retired.purchases) <> (select count(*) from sales.purchases)
    or (select count(*) from retired.meta_list_members) <> (select count(*) from sales.meta_list_members) then
    raise exception 'Row counts differ after the move; nothing was changed.';
  end if;
end $$;

-- ------------------------------------------------------------------ 6. rules that span every center
-- One open enquiry per phone number, across every institution and center (as before the split).
create table enquiries.open_phones (
  phone text primary key,
  enquiry_id text not null
);
insert into enquiries.open_phones select phone, id from enquiries.enquiries where status = 'OPEN';

create or replace function enquiries.enq_open_phone() returns trigger language plpgsql as $$
begin
  if tg_op in ('UPDATE', 'DELETE') and old.status = 'OPEN' then
    delete from enquiries.open_phones where phone = old.phone and enquiry_id = old.id;
  end if;
  if tg_op in ('UPDATE', 'INSERT') and new.status = 'OPEN' then
    insert into enquiries.open_phones (phone, enquiry_id) values (new.phone, new.id);
  end if;
  return null;
end $$;
-- A transfer to another center is carried out as a delete and an insert, which these follow too.
create trigger enquiries_open_phone_add after insert or delete on enquiries.enquiries for each row execute function enquiries.enq_open_phone();
create trigger enquiries_open_phone_change after update on enquiries.enquiries for each row
  when (old.status is distinct from new.status or old.phone is distinct from new.phone) execute function enquiries.enq_open_phone();

create trigger enquiries_alerts_reset after update on enquiries.enquiries for each row execute function enquiries.enq_alerts_reset();

-- ------------------------------------------------------------------ 7. center customers and Meta people, kept in step

create or replace function sales.refresh_center_customer(p_inst text, p_center text, p_customer text) returns void language plpgsql as $$
declare s record;
begin
  select count(*)::int n, min(bought_at) first_at, max(bought_at) last_at, coalesce(sum(value), 0)::bigint life,
    coalesce(sum(value) filter (where bought_at >= now() - interval '365 days'), 0)::bigint spend,
    coalesce((select array_agg(distinct x order by x) from sales.purchases q, unnest(q.categories) x
      where q.institution_id = p_inst and q.center_id = p_center and q.customer_id = p_customer), '{}') cats
  into s from sales.purchases where institution_id = p_inst and center_id = p_center and customer_id = p_customer;
  if s.n = 0 then
    delete from sales.center_customers where institution_id = p_inst and center_id = p_center and customer_id = p_customer;
  elsif exists (select 1 from sales.customers where id = p_customer and institution_id = p_inst) then
    insert into sales.center_customers as cc (institution_id, center_id, customer_id, first_bought_at, last_bought_at, visits, lifetime, spend_12m, categories)
    values (p_inst, p_center, p_customer, s.first_at, s.last_at, s.n, s.life, s.spend, s.cats)
    on conflict (customer_id, institution_id, center_id) do update set first_bought_at = excluded.first_bought_at, last_bought_at = excluded.last_bought_at,
      visits = excluded.visits, lifetime = excluded.lifetime, spend_12m = excluded.spend_12m, categories = excluded.categories, updated_at = now()
    where (cc.first_bought_at, cc.last_bought_at, cc.visits, cc.lifetime, cc.spend_12m, cc.categories)
      is distinct from (excluded.first_bought_at, excluded.last_bought_at, excluded.visits, excluded.lifetime, excluded.spend_12m, excluded.categories);
  end if;
end $$;

-- Daily: spend over the last 12 months falls as old purchases age out. Answers how many changed.
create or replace function sales.refresh_spend_12m() returns integer language plpgsql as $$
declare v_count integer;
begin
  update sales.center_customers cc set spend_12m = x.spend, updated_at = now()
  from (select c.institution_id, c.center_id, c.customer_id,
      coalesce((select sum(p.value) from sales.purchases p where p.institution_id = c.institution_id and p.center_id = c.center_id
        and p.customer_id = c.customer_id and p.bought_at >= now() - interval '365 days'), 0)::bigint spend
    from sales.center_customers c where c.spend_12m > 0) x
  where cc.institution_id = x.institution_id and cc.center_id = x.center_id and cc.customer_id = x.customer_id and cc.spend_12m <> x.spend;
  get diagnostics v_count = row_count;
  return v_count;
end $$;

create or replace function audience.refresh_person(p_inst text, p_center text, p_phone text) returns void language plpgsql as $$
declare
  v_hash text := enquiries.enq_phone_hash(p_phone);
  e record;
  b record;
  v_out boolean;
begin
  if v_hash is null or p_inst is null or p_center is null then return; end if;
  select count(*)::int n, min(created_at) first_at, max(created_at) last_at,
    (array_agg(status order by created_at desc))[1] status, (array_agg(source order by created_at desc))[1] source,
    coalesce((select array_agg(distinct x order by x) from enquiries.enquiries q, unnest(q.categories) x
      where q.institution_id = p_inst and q.center_id = p_center and q.phone = p_phone), '{}') cats
  into e from enquiries.enquiries where institution_id = p_inst and center_id = p_center and phone = p_phone;
  select cc.visits, cc.first_bought_at, cc.last_bought_at, cc.lifetime, cc.spend_12m, cc.categories
  into b from sales.center_customers cc join sales.customers c on c.id = cc.customer_id and c.institution_id = cc.institution_id
  where cc.institution_id = p_inst and cc.center_id = p_center and c.phone = p_phone;
  if e.n = 0 and b.visits is null then
    delete from audience.people where institution_id = p_inst and center_id = p_center and phone_hash = v_hash;
    return;
  end if;
  -- As lib/meta-lists.ts `allowed`: opted out anywhere, or do-not-contact or kept out on any enquiry of the number.
  v_out := exists (select 1 from enquiries.meta_ad_opt_outs o where o.phone_key = p_phone)
    or exists (select 1 from enquiries.enquiries k where k.phone = p_phone and (k.dnc or k.meta_out));
  insert into audience.people as pe (institution_id, center_id, phone_hash, country_hash, enquiries, first_enquiry_at, last_enquiry_at, last_status, last_source,
      enquiry_categories, visits, first_bought_at, last_bought_at, lifetime, spend_12m, bought_categories, opted_out)
  values (p_inst, p_center, v_hash, case when p_phone ~ '^\d{10}$' then encode(sha256(convert_to('in', 'UTF8')), 'hex') end,
    e.n, e.first_at, e.last_at, e.status, e.source, e.cats,
    coalesce(b.visits, 0), b.first_bought_at, b.last_bought_at, coalesce(b.lifetime, 0), coalesce(b.spend_12m, 0), coalesce(b.categories, '{}'), v_out)
  on conflict (phone_hash, institution_id, center_id) do update set country_hash = excluded.country_hash, enquiries = excluded.enquiries,
    first_enquiry_at = excluded.first_enquiry_at, last_enquiry_at = excluded.last_enquiry_at, last_status = excluded.last_status, last_source = excluded.last_source,
    enquiry_categories = excluded.enquiry_categories, visits = excluded.visits, first_bought_at = excluded.first_bought_at, last_bought_at = excluded.last_bought_at,
    lifetime = excluded.lifetime, spend_12m = excluded.spend_12m, bought_categories = excluded.bought_categories, opted_out = excluded.opted_out, updated_at = now()
  where (pe.enquiries, pe.first_enquiry_at, pe.last_enquiry_at, pe.last_status, pe.last_source, pe.enquiry_categories, pe.visits, pe.first_bought_at,
      pe.last_bought_at, pe.lifetime, pe.spend_12m, pe.bought_categories, pe.opted_out)
    is distinct from (excluded.enquiries, excluded.first_enquiry_at, excluded.last_enquiry_at, excluded.last_status, excluded.last_source, excluded.enquiry_categories,
      excluded.visits, excluded.first_bought_at, excluded.last_bought_at, excluded.lifetime, excluded.spend_12m, excluded.bought_categories, excluded.opted_out);
end $$;

-- Every center that knows this number: after an opt-out, or do-not-contact, changes.
create or replace function audience.refresh_phone(p_phone text) returns void language plpgsql as $$
declare r record;
begin
  for r in
    select institution_id, center_id from audience.people where phone_hash = enquiries.enq_phone_hash(p_phone)
    union select institution_id, center_id from enquiries.enquiries where phone = p_phone
  loop
    perform audience.refresh_person(r.institution_id, r.center_id, p_phone);
  end loop;
end $$;

create or replace function sales.purchases_changed() returns trigger language plpgsql as $$
begin
  if tg_op in ('UPDATE', 'DELETE') then perform sales.refresh_center_customer(old.institution_id, old.center_id, old.customer_id); end if;
  if tg_op in ('UPDATE', 'INSERT') and (tg_op = 'INSERT' or (new.institution_id, new.center_id, new.customer_id) is distinct from (old.institution_id, old.center_id, old.customer_id)
      or new.value <> old.value or new.bought_at <> old.bought_at or new.categories <> old.categories) then
    perform sales.refresh_center_customer(new.institution_id, new.center_id, new.customer_id);
  end if;
  return null;
end $$;
create trigger purchases_changed after insert or update or delete on sales.purchases for each row execute function sales.purchases_changed();

create or replace function sales.center_customers_changed() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    perform audience.refresh_person(old.institution_id, old.center_id,
      (select phone from sales.customers where id = old.customer_id and institution_id = old.institution_id));
  else
    perform audience.refresh_person(new.institution_id, new.center_id,
      (select phone from sales.customers where id = new.customer_id and institution_id = new.institution_id));
  end if;
  return null;
end $$;
create trigger center_customers_changed after insert or update or delete on sales.center_customers for each row execute function sales.center_customers_changed();

create or replace function enquiries.enq_people_changed() returns trigger language plpgsql as $$
begin
  if tg_op in ('UPDATE', 'DELETE') then perform audience.refresh_person(old.institution_id, old.center_id, old.phone); end if;
  if tg_op in ('UPDATE', 'INSERT') then perform audience.refresh_person(new.institution_id, new.center_id, new.phone); end if;
  -- Do-not-contact and kept-out follow the number everywhere.
  if tg_op = 'UPDATE' and (old.dnc, old.meta_out) is distinct from (new.dnc, new.meta_out) then perform audience.refresh_phone(new.phone); end if;
  return null;
end $$;
create trigger enquiries_people_add after insert or delete on enquiries.enquiries for each row execute function enquiries.enq_people_changed();
create trigger enquiries_people_change after update on enquiries.enquiries for each row
  when ((old.status, old.phone, old.source, old.categories, old.dnc, old.meta_out, old.center_id, old.created_at)
    is distinct from (new.status, new.phone, new.source, new.categories, new.dnc, new.meta_out, new.center_id, new.created_at))
  execute function enquiries.enq_people_changed();

create or replace function enquiries.enq_opt_out_changed() returns trigger language plpgsql as $$
begin
  perform audience.refresh_phone(case when tg_op = 'DELETE' then old.phone_key else new.phone_key end);
  return null;
end $$;
create trigger opt_outs_people after insert or delete on enquiries.meta_ad_opt_outs for each row execute function enquiries.enq_opt_out_changed();

-- Filled once from what is there now.
select sales.refresh_center_customer(institution_id, center_id, customer_id)
from (select distinct institution_id, center_id, customer_id from sales.purchases) x;
select audience.refresh_person(institution_id, center_id, phone)
from (select institution_id, center_id, phone from enquiries.enquiries
      union select cc.institution_id, cc.center_id, c.phone from sales.center_customers cc join sales.customers c on c.id = cc.customer_id and c.institution_id = cc.institution_id) x;

-- ------------------------------------------------------------------ 8. enquiries functions that need the center

-- As in 0010; items read from the enquiry's own center table.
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
    'items', (select jsonb_agg(jsonb_build_array(i.name, i.colour, i.size, i.result) order by i.position) from enquiries.enquiry_items_parts i
      where i.institution_id = e.institution_id and i.center_id = e.center_id and i.enquiry_id = e.id)
  ));
$$;

-- As in 0001; items and history from the enquiry's own center tables, without the table keys.
create or replace function enquiries.enq_get(p jsonb) returns jsonb language sql stable as $$
  select jsonb_strip_nulls(to_jsonb(e) - 'request_key' - 'alerted' - 'prior' - 'updated_at' - 'institution_id')
    || jsonb_build_object(
      'tries', e.tries, 'categories', to_jsonb(e.categories), 'has_prior', e.prior is not null,
      'items', coalesce((select jsonb_agg(jsonb_strip_nulls(to_jsonb(i) - 'enquiry_id' - 'position' - 'prior' - 'prior_why' - 'asked_at' - 'from_order' - 'institution_id' - 'center_id') order by i.position)
        from enquiries.enquiry_items_parts i where i.institution_id = e.institution_id and i.center_id = e.center_id and i.enquiry_id = e.id), '[]'::jsonb),
      'events', case when p ? 'bare' then '[]'::jsonb else coalesce((select jsonb_agg(jsonb_build_array(v.at, v.actor_id, v.action, v.detail) order by v.id desc)
        from (select * from enquiries.enquiry_events_parts where institution_id = e.institution_id and center_id = e.center_id and enquiry_id = e.id order by id desc limit 40) v), '[]'::jsonb) end)
  from enquiries.enquiries e
  where e.id = p->>'id' and (p->>'owner' is null or e.owner_id = p->>'owner');
$$;

-- As in 0001, writing straight to the enquiry's center table.
create or replace function enquiries.enq_replace_items(p_id text, p_items jsonb) returns void language plpgsql as $$
declare v_inst text; v_center text;
begin
  select institution_id, center_id into v_inst, v_center from enquiries.enquiries where id = p_id;
  if v_inst is null then return; end if;
  -- What a sale recorded stays, whatever a form that was open before it leaves out.
  delete from enquiries.enquiry_items_parts d where d.institution_id = v_inst and d.center_id = v_center and d.enquiry_id = p_id
    and not d.from_order and d.result not in ('BOUGHT', 'DIFFERENT') and not exists (select 1 from jsonb_array_elements(p_items) x where x->>'id' = d.id);
  insert into enquiries.enquiry_items_parts as t (id, enquiry_id, position, product_id, colour_id, size_id, name, code, colour, size, category, price, stock, qty, result, why, suggest, institution_id, center_id)
  -- An id already used by another enquiry would be skipped, so this one is given its own.
  select case when exists (select 1 from enquiries.enquiry_items_parts o where o.id = x->>'id' and o.enquiry_id <> p_id) then gen_random_uuid()::text else x->>'id' end, p_id, n::int, x->>'product_id', x->>'colour_id', x->>'size_id', x->>'name', coalesce(x->>'code', ''), coalesce(x->>'colour', ''),
         coalesce(x->>'size', ''), coalesce(x->>'category', ''), (x->>'price')::int, (x->>'stock')::int, coalesce((x->>'qty')::int, 1), coalesce(x->>'result', 'ASKED'), x->>'why', x->>'suggest', v_inst, v_center
    from jsonb_array_elements(p_items) with ordinality t(x, n)
  -- Only the result and place of one already recorded can change: the rest is that day's.
  on conflict (id, institution_id, center_id) do update set position = excluded.position, qty = excluded.qty, result = excluded.result, why = excluded.why,
      suggest = case when excluded.result = t.result then excluded.suggest end
    where t.enquiry_id = excluded.enquiry_id;
end $$;

-- As in 0014, plus: the enquiry's institution (its tables), and an id never used at any center.
create or replace function enquiries.enq_create(p jsonb) returns jsonb language plpgsql as $$
declare
  v enquiries.enquiries;
  v_no integer;
  v_row jsonb := p->'row';
  v_inst text;
begin
  -- Two people registering the same phone at once take turns, and a refused one uses no number.
  perform 1 from enquiries.enquiry_settings where id = 1 for update;
  select * into v from enquiries.enquiries where request_key = v_row->>'request_key';
  if found then return jsonb_build_object('id', v.id, 'no', v.no, 'repeated', true); end if;
  select institution_id into v_inst from org.centers where id = v_row->>'center_id';
  if v_inst is null then raise exception 'An enquiry needs a center.'; end if;
  if exists (select 1 from enquiries.enquiries where id = v_row->>'id') then return jsonb_build_object('taken', true); end if;
  if coalesce(v_row->>'status', 'OPEN') = 'OPEN' then
    select * into v from enquiries.enquiries where phone = v_row->>'phone' and status = 'OPEN';
    if found then return jsonb_build_object('taken', true, 'id', v.id, 'no', v.no, 'owner', v.owner_id); end if;
  end if;
  v_no := enquiries.enq_next_no(v_row->>'center_id');
  -- What somebody asked about their own number follows the number.
  v_row := v_row || jsonb_build_object(
    'institution_id', v_inst,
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

-- As in 0001 (the shop's orders), writing items straight to the enquiry's center table.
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
    insert into enquiries.enquiry_items_parts (id, enquiry_id, position, product_id, colour_id, size_id, name, code, colour, size, category, price, stock, qty, result, from_order, institution_id, center_id)
    select (o->>'id') || ':' || n, v.id, 100 + n::int, l->>'p', l->>'c', l->>'s', coalesce(l->>'n', ''), coalesce(l->>'k', ''), coalesce(l->>'cn', ''), coalesce(l->>'sn', ''),
        coalesce(l->>'cat', ''), (l->>'r')::int, null, coalesce((l->>'q')::int, 1), 'BOUGHT', true, v.institution_id, v.center_id
      from jsonb_array_elements(o->'lines') with ordinality t(l, n)
      where not exists (select 1 from enquiries.enquiry_items i where i.enquiry_id = v.id and i.product_id = l->>'p' and (i.colour_id is null or i.colour_id = l->>'c') and (i.size_id is null or i.size_id = l->>'s'))
      on conflict (id, institution_id, center_id) do nothing;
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

-- ------------------------------------------------------------------ 9. the old tables: kept, closed to the app
do $$
declare t record; api_role text;
begin
  for t in select tablename from pg_tables where schemaname = 'retired' loop
    execute format('alter table retired.%I enable row level security', t.tablename);
    execute format('drop policy if exists app_rows on retired.%I', t.tablename);
    if exists (select 1 from pg_roles where rolname = 'arex_meta_management_app') then
      execute format('revoke all on retired.%I from arex_meta_management_app', t.tablename);
    end if;
    foreach api_role in array array['anon', 'authenticated', 'service_role'] loop
      if exists (select 1 from pg_roles where rolname = api_role) then execute format('revoke all on retired.%I from %I', t.tablename, api_role); end if;
    end loop;
  end loop;
  foreach api_role in array array['arex_meta_management_app', 'anon', 'authenticated', 'service_role'] loop
    if exists (select 1 from pg_roles where rolname = api_role) then execute format('revoke all on schema retired from %I', api_role); end if;
  end loop;
end $$;
