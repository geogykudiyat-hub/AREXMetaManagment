import { sql, type SQL } from "drizzle-orm";
import { getDb } from "@/db";
import { accessFor, type Access } from "@/lib/org";
import { AppError, type SignedInUser } from "@/lib/session";

/**
 * Customers and their purchases. A customer's tier at a center is their spend there over the last 12 months, against
 * that center's value tiers. Who sees what, decided here from the signed-in person:
 *   * Administrators: every center of every institution. Managers: the centers they manage.
 *   * Sales staff: at their centers, only the customers they have sold to themselves.
 * Sales are recorded at centers the person works at (administrators: any active center of their institution).
 */

type Db = Pick<ReturnType<typeof getDb>, "execute">;
type Row = Record<string, unknown>;
/** How far back spend counts towards a tier. The same 365 days as sales.refresh_center_customer (db/migrations/0019). */
export const tierWindowDays = 365;
const pageSize = 50;
const rows = async <T = Row>(db: Db, query: SQL) => (await db.execute(query)) as unknown as T[];

/** Centers whose customers this person sees; `all` says whether they see every customer there or only their own. */
async function visibleCenter(access: Access, centerId: string) {
  if (!access.admin && !access.institutionId) throw new AppError("Ask an administrator to add you to a center first.", 403);
  // Administrators see every center of every institution; staff only their own institution's.
  const [center] = await rows<{ id: string; institution_id: string }>(getDb(), sql`select id, institution_id from org.centers where id = ${centerId}
    ${access.admin ? sql`` : sql`and institution_id = ${access.institutionId}`}`);
  const role = access.admin ? "admin" : access.centers.get(centerId);
  if (!center || !role) throw new AppError("This center isn't one of yours.", 403);
  return { all: role !== "sales", institutionId: center.institution_id };
}

/** A center this person may record a sale at. */
async function sellingCenter(access: Access, centerId: string) {
  if (!access.admin && !access.institutionId) throw new AppError("Ask an administrator to add you to a center first.", 403);
  const [center] = await rows<{ id: string; institution_id: string }>(getDb(), sql`select id, institution_id from org.centers where id = ${centerId} and active
    ${access.admin ? sql`` : sql`and institution_id = ${access.institutionId}`}`);
  if (!center || !(access.admin || access.centers.has(centerId))) throw new AppError("You can only record sales at a center you work at.", 403);
  return { institutionId: center.institution_id, centerId };
}

/** The center's active categories with these ids; all of them must exist. */
async function checkCategories(centerId: string, ids: string[]) {
  const unique = [...new Set(ids)];
  if (!unique.length) throw new AppError("Choose what they bought.", 400);
  const found = await rows<{ id: string }>(getDb(), sql`select id from org.categories where center_id = ${centerId} and active and id in ${unique}`);
  if (found.length !== unique.length) throw new AppError("One of these categories no longer exists. Reload and try again.", 409);
  return unique;
}

/* ---------------------------------------------------------------- reading */

export type ListQuery = { centerId: string; tier?: string; category?: string; q?: string; offset: number };

/** One center's customers, highest spend first, 50 at a time, with each tier's count and total over the whole list. */
export async function listCustomers(user: SignedInUser, query: ListQuery) {
  const access = await accessFor(user);
  const { all } = await visibleCenter(access, query.centerId);
  const scope = all ? sql`` : sql`and cc.customer_id in (select customer_id from sales.purchases where center_id = ${query.centerId} and sold_by = ${user.id})`;
  const search = (query.q ?? "").trim();
  const digits = search.replace(/\D/g, "");
  const match = search ? sql`and (cu.name ilike ${"%" + search.replace(/[\\%_]/g, m => "\\" + m) + "%"} ${digits.length >= 3 ? sql`or cu.phone like ${"%" + digits + "%"}` : sql``})` : sql``;
  const [result] = await rows<{ summary: Row[]; rows: Row[]; tiers: Row[] }>(getDb(), sql`
    with c as (
      -- The customer as this center sees them (sales.center_customers, kept up to date from purchases).
      select cc.customer_id, cc.spend_12m spend, cc.lifetime, cc.visits buys, cc.last_bought_at last, cc.categories cats, cu.name, cu.phone,
        (select t.id from org.value_tiers t where t.center_id = ${query.centerId} and t.min_value <= cc.spend_12m order by t.min_value desc limit 1) tier
      from sales.center_customers cc join sales.customers cu on cu.id = cc.customer_id and cu.institution_id = cc.institution_id
      where cc.center_id = ${query.centerId} ${scope} ${match}),
    f as (select * from c where ${query.category ?? null}::text is null or ${query.category ?? null}::text = any (cats))
    select
      (select coalesce(jsonb_agg(jsonb_build_object('tier', tier, 'count', n, 'total', total)), '[]') from (select tier, count(*)::int n, sum(spend)::bigint total from f group by tier) x) summary,
      (select coalesce(jsonb_agg(r), '[]') from (
        select customer_id id, name, phone, spend, lifetime, buys, last, cats, tier from f
        where ${query.tier ?? null}::text is null or tier = ${query.tier ?? null}::text
        order by spend desc, last desc, customer_id limit ${pageSize + 1} offset ${query.offset}) r) rows,
      (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'label', label, 'minValue', min_value) order by min_value desc), '[]') from org.value_tiers where center_id = ${query.centerId}) tiers`);
  const list = result?.rows ?? [];
  return { tiers: result?.tiers ?? [], summary: result?.summary ?? [], rows: list.slice(0, pageSize), more: list.length > pageSize, windowDays: tierWindowDays };
}

/** A customer this person may open: administrators and the center's managers any, sales staff only those they sold to. */
async function visibleCustomer(user: SignedInUser, centerId: string, customerId: string) {
  const access = await accessFor(user);
  const { all, institutionId } = await visibleCenter(access, centerId);
  const db = getDb();
  const [customer] = await rows<{ id: string; name: string; phone: string }>(db, sql`select id, name, phone from sales.customers where id = ${customerId} and institution_id = ${institutionId}`);
  const mine = all ? true : (await rows(db, sql`select 1 from sales.purchases where institution_id = ${institutionId} and center_id = ${centerId} and customer_id = ${customerId} and sold_by = ${user.id} limit 1`)).length > 0;
  if (!customer || !mine) throw new AppError("This customer isn't one of yours.", 404);
  return customer;
}

/** Whether a number is kept out of Meta Ads, and whether it is also marked do-not-contact on an enquiry. */
async function metaFlags(phone: string) {
  const [flags] = await rows<{ out: boolean; dnc: boolean }>(getDb(), sql`
    select exists (select 1 from enquiries.meta_ad_opt_outs where phone_key = ${phone}) "out",
      exists (select 1 from enquiries.enquiries where phone = ${phone} and dnc) dnc`);
  return { metaOut: Boolean(flags?.out), dnc: Boolean(flags?.dnc) };
}

/** One customer at one center: their purchases there, newest first. */
export async function customerDetail(user: SignedInUser, centerId: string, customerId: string) {
  const customer = await visibleCustomer(user, centerId, customerId);
  const db = getDb();
  const purchases = await rows(db, sql`
    select p.id, p.value, to_jsonb(p.categories) categories, p.source, p.bought_at, u.full_name sold_by, e.no enquiry_no
    from sales.purchases p left join accounts.users u on u.id = p.sold_by left join enquiries.enquiries e on e.id = p.enquiry_id
    where p.customer_id = ${customerId} and p.center_id = ${centerId} order by p.bought_at desc limit 100`);
  return { customer, purchases, ...(await metaFlags(customer.phone)) };
}

/**
 * "Keep out of Meta Ads" for one customer, by whoever may open them. The number comes from the database, never from
 * the browser. On: saved in the opt-out list every part of Meta Ads obeys (and on the number's enquiries, so both
 * switches agree); every result not yet sent for that number is refused; the next audience update drops them. Off: the
 * opt-out is removed. Each change is written to the Meta Ads audit.
 */
export async function setMetaOut(user: SignedInUser, centerId: string, customerId: string, on: boolean) {
  const customer = await visibleCustomer(user, centerId, customerId);
  await getDb().transaction(async tx => {
    if (on) {
      await tx.execute(sql`insert into enquiries.meta_ad_opt_outs (phone_key, source_kind, source_id, opted_out_by) values (${customer.phone}, 'customer', ${customer.id}, ${String(user.id)})
        on conflict (phone_key) do nothing`);
      await tx.execute(sql`update meta_ads.meta_ad_results set status = 'refused', claimed_at = null, note = 'Not sent: this person asked to be kept out of Meta Ads.'
        where phone_hash = enquiries.enq_phone_hash(${customer.phone}) and status in ('waiting', 'held')`);
    } else {
      await tx.execute(sql`delete from enquiries.meta_ad_opt_outs where phone_key = ${customer.phone}`);
    }
    await tx.execute(sql`update enquiries.enquiries set meta_out = ${on}, version = version + 1, updated_at = now() where phone = ${customer.phone} and meta_out is distinct from ${on}`);
    await tx.execute(sql`insert into meta_ads.meta_ad_audit (store_id, actor, action, detail) values (null, ${user.id}, ${on ? "opt_out_on" : "opt_out_off"}, ${JSON.stringify({ customerId: customer.id, centerId })}::jsonb)`);
  });
  return metaFlags(customer.phone);
}

/** For the Sold step: how much this phone number has spent at the center in the window, and the center's tiers. */
export async function spendAt(user: SignedInUser, centerId: string, phone: string) {
  const access = await accessFor(user);
  const { institutionId } = await sellingCenter(access, centerId);
  const [row] = await rows<{ spend: number; tiers: Row[] }>(getDb(), sql`
    select coalesce((select cc.spend_12m from sales.center_customers cc join sales.customers c on c.id = cc.customer_id and c.institution_id = cc.institution_id
        where cc.institution_id = ${institutionId} and cc.center_id = ${centerId} and c.phone = ${phone}), 0)::bigint spend,
      (select coalesce(jsonb_agg(jsonb_build_object('label', label, 'minValue', min_value) order by min_value desc), '[]') from org.value_tiers where center_id = ${centerId}) tiers`);
  return { spend: Number(row?.spend ?? 0), tiers: row?.tiers ?? [] };
}

/* ---------------------------------------------------------------- recording sales */

type NewPurchase = { phone: string; name: string; value: number; categories: string[]; boughtAt: string; importKey?: string };

/**
 * Adds purchases at one center in one statement (one round trip, whatever the number of rows): creates or updates each
 * customer, then the purchases. Rows already uploaded (same fingerprint) or an enquiry already recorded are skipped.
 */
async function insertPurchases(db: Db, at: { institutionId: string; centerId: string }, by: number, source: "ENQUIRY" | "WALK_IN" | "UPLOAD", list: NewPurchase[], enquiryId?: string) {
  const input = JSON.stringify(list.map(p => ({ phone: p.phone, name: p.name, value: p.value, cats: p.categories.join(","), bought_at: p.boughtAt, key: p.importKey ?? null })));
  const [result] = await rows<{ added: number }>(db, sql`
    with input as (select * from jsonb_to_recordset(${input}::text::jsonb) as x(phone text, name text, value bigint, cats text, bought_at timestamptz, key text)),
    people as (
      insert into sales.customers (id, institution_id, phone, name)
      select gen_random_uuid()::text, ${at.institutionId}, phone, coalesce(max(nullif(name, '')), '') from input group by phone
      on conflict (institution_id, phone) do update set
        name = case when excluded.name <> '' then excluded.name else sales.customers.name end, updated_at = now()
      returning id, phone),
    added as (
      insert into sales.purchases (id, customer_id, center_id, institution_id, enquiry_id, value, categories, source, sold_by, bought_at, import_key, created_by)
      select gen_random_uuid()::text, people.id, ${at.centerId}, ${at.institutionId}, ${enquiryId ?? null}, i.value, string_to_array(i.cats, ','), ${source},
        ${source === "UPLOAD" ? null : by}, i.bought_at, i.key, ${by}
      from input i join people on people.phone = i.phone
      on conflict do nothing returning 1)
    select count(*)::int added from added`);
  return result?.added ?? 0;
}

export type Sale = { centerId: string; categories: string[] };

/** Checks a sale from an enquiry before it is saved: the center, the categories and the number. */
export async function prepareSale(user: SignedInUser, sale: Sale | undefined) {
  if (!sale) throw new AppError("Choose what they bought and where.", 400);
  const access = await accessFor(user);
  const at = await sellingCenter(access, sale.centerId);
  return { at, categories: await checkCategories(at.centerId, sale.categories) };
}

/** Records an enquiry's sale, inside the same transaction that marks the enquiry sold. */
export async function recordEnquirySale(db: Db, user: SignedInUser, prepared: Awaited<ReturnType<typeof prepareSale>>, enquiryId: string, value: number) {
  const [e] = await rows<{ phone: string; name: string }>(db, sql`select phone, name from enquiries.enquiries where id = ${enquiryId}`);
  if (!e || e.phone.startsWith("removed:")) throw new AppError("This enquiry's number was removed, so the sale can't be recorded.", 409);
  await insertPurchases(db, prepared.at, user.id, "ENQUIRY", [{ phone: e.phone, name: e.name, value, categories: prepared.categories, boughtAt: new Date().toISOString() }], enquiryId);
}

/** Reopening a sold enquiry takes its sale back out. */
export async function removeEnquirySale(db: Db, enquiryId: string) {
  await db.execute(sql`delete from sales.purchases where enquiry_id = ${enquiryId} and source = 'ENQUIRY'`);
}

/** The daily job: 12-month spend falls as old purchases age out. Answers how many center customers changed. */
export async function refreshSpend() {
  const [row] = await rows<{ changed: number }>(getDb(), sql`select sales.refresh_spend_12m() changed`);
  return { changed: row?.changed ?? 0 };
}

/** A customer who bought without an enquiry. */
export async function addWalkIn(user: SignedInUser, input: { centerId: string; name: string; phone: string; categories: string[]; value: number; boughtAt?: string }) {
  const access = await accessFor(user);
  const at = await sellingCenter(access, input.centerId);
  const categories = await checkCategories(at.centerId, input.categories);
  await insertPurchases(getDb(), at, user.id, "WALK_IN", [{ phone: input.phone, name: input.name, value: input.value, categories, boughtAt: input.boughtAt ?? new Date().toISOString() }]);
  return { added: 1 };
}

/** Up to 500 rows of a file, already checked in the browser and checked again here. Managers and administrators only. */
export async function uploadCustomers(user: SignedInUser, input: { centerId: string; rows: Array<{ name: string; phone: string; categories: string[]; value: number; date: string }> }) {
  const access = await accessFor(user);
  const at = await sellingCenter(access, input.centerId);
  if (!(access.admin || access.centers.get(input.centerId) === "manager")) throw new AppError("Only managers and administrators can upload customers.", 403);
  const known = await rows<{ id: string; name: string }>(getDb(), sql`select id, name from org.categories where center_id = ${at.centerId} and active`);
  const byName = new Map(known.map(c => [c.name.toLowerCase(), c.id]));
  const list: NewPurchase[] = [];
  for (const [index, row] of input.rows.entries()) {
    const ids = row.categories.map(name => byName.get(name.toLowerCase()));
    if (!ids.length || ids.some(id => !id)) throw new AppError(`Row ${index + 1}: a category isn't in your list. Check the file and try again.`, 400);
    const categories = [...new Set(ids as string[])].sort();
    const key = await fingerprint([at.centerId, row.phone, row.value, row.date, categories.join(",")].join("|"));
    list.push({ phone: row.phone, name: row.name, value: row.value, categories, boughtAt: `${row.date}T12:00:00+05:30`, importKey: key });
  }
  const added = await insertPurchases(getDb(), at, user.id, "UPLOAD", list);
  return { added, skipped: list.length - added };
}

async function fingerprint(text: string) {
  return Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))).toString("hex").slice(0, 32);
}
