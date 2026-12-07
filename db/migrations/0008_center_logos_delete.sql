-- Logo and categories belong to each center (institutions have neither). Centers and institutions can be deleted
-- (restorable for 30 days) and staff deactivated. Existing data is moved, nothing in use is dropped.

alter table org.centers add column if not exists logo bytea;
alter table org.centers add column if not exists logo_type text;
alter table org.centers add column if not exists logo_hash text;
alter table org.centers add column if not exists deleted_at text;
alter table org.institutions add column if not exists deleted_at text;
alter table accounts.users add column if not exists deactivated_at text;

-- An institution's logo becomes the logo of each of its centers, so nothing that showed it goes blank.
update org.centers c set logo = i.logo, logo_type = i.logo_type, logo_hash = i.logo_hash
  from org.institutions i where i.id = c.institution_id and i.logo is not null and c.logo is null;

-- Each institution category is given to every center of that institution. The oldest center keeps the same id; the
-- others get copies with new ids, and their past sales are pointed at their own copy.
alter table org.categories add column if not exists center_id text;
-- Names are unique per center from now on; the old per-institution rule would block the copies.
drop index if exists org.uq_categories_name;
create temporary table category_moves as
  select k.id old_id, c.id center_id,
    case when row_number() over (partition by k.id order by c.created_at, c.id) = 1 then k.id else gen_random_uuid()::text end new_id
  from org.categories k join org.centers c on c.institution_id = k.institution_id
  where k.center_id is null;
insert into org.categories (id, institution_id, center_id, name, position, active, created_at)
  select m.new_id, k.institution_id, m.center_id, k.name, k.position, k.active, k.created_at
  from category_moves m join org.categories k on k.id = m.old_id where m.new_id <> m.old_id;
update org.categories k set center_id = m.center_id from category_moves m where m.old_id = k.id and m.new_id = k.id;
update sales.purchases p set categories = (
    select array_agg(coalesce(m.new_id, x) order by n) from unnest(p.categories) with ordinality u(x, n)
    left join category_moves m on m.old_id = x and m.center_id = p.center_id)
  where exists (select 1 from category_moves m where m.old_id = any (p.categories) and m.center_id = p.center_id and m.new_id <> m.old_id);
-- Categories of an institution that has no center yet have nowhere to go.
delete from org.categories where center_id is null;
drop table category_moves;

alter table org.categories drop constraint if exists categories_institution_id_institutions_id_fk;
alter table org.categories drop column if exists institution_id;
alter table org.categories alter column center_id set not null;
alter table org.categories add constraint categories_center_id_centers_id_fk foreign key (center_id) references org.centers (id) on delete cascade;
create unique index uq_categories_name on org.categories using btree (center_id, lower(name));

alter table org.institutions drop column if exists logo;
alter table org.institutions drop column if exists logo_type;
alter table org.institutions drop column if exists logo_hash;

-- A deleted center's code can be used again.
drop index if exists org.uq_centers_code;
create unique index uq_centers_code on org.centers using btree (institution_id, lower(code)) where deleted_at is null;
