import { sql, type SQL } from "drizzle-orm";
import { getDb } from "@/db";
import { centerConnection, graphBase } from "@/lib/meta-ads";
import { lookalikeSpec } from "@/lib/meta-rules";
import { accessFor } from "@/lib/org";
import { AppError, type SignedInUser } from "@/lib/session";

/**
 * Customer lists in Meta, one set per center:
 *   * value-tier lists ("Kochi · High value"), with the people whose 12-month spend there is in that tier (design C);
 *   * one value-based list ("Kochi · Buyers by value") with every recent buyer and their spend as LOOKALIKE_VALUE;
 *   * labelled audiences (Meta Ads → Audience, design A): one of Meta's audience labels, for one category of the
 *     center or all of them, over the last N days (rules in `labelled` below), with an optional 1% Lookalike.
 * Only scrambled phone numbers (SHA-256 of the number with its country code) and spend amounts leave the server. People
 * marked do-not-contact or kept out of Meta ads are never sent, and are taken out of a list they are already in.
 * Each run sends only the changes since the last (sales.meta_list_members remembers what Meta has).
 */

/** Meta takes at most 10,000 people per request. */
const chunk = 10_000;
/** Meta won't show ads to a customer list smaller than this, nor make a Lookalike from it. */
export const metaMinimumPeople = 100;

/** Meta's audience labels (Marketing API `audience_labels`), in the groups Ads Manager shows them in. */
export const metaLabels = {
  HIGH_VALUE_CUSTOMERS: { group: "customers", word: "High value" },
  LOW_VALUE_CUSTOMERS: { group: "customers", word: "Low value" },
  AT_RISK: { group: "customers", word: "At risk" },
  DISENGAGED: { group: "customers", word: "Disengaged" },
  GENERAL_CUSTOMERS: { group: "customers", word: "General customers" },
  QUALIFIED_LEADS: { group: "engaged", word: "Qualified leads" },
  DISQUALIFIED_LEADS: { group: "engaged", word: "Disqualified leads" },
  ENGAGED_USERS: { group: "engaged", word: "Enquired, didn't buy" },
} as const;
export type MetaLabel = keyof typeof metaLabels;
/** At risk: a repeat buyer who has bought nothing for this many days (but did within the period). */
export const atRiskQuietDays = 90;

/**
 * Custom audiences (design option A, 8 Dec 2026): ticks over what the enquiry module records and what the customer
 * data holds. Ticks in one group are alternatives ("Lost or Couldn't connect"); every ticked group must hold. When both
 * blocks have ticks, a person must be in both (an enquiry that matches, and a customer that matches). Stored as keys
 * like "status:LOST", "label:hot", "tier:<id>", "spend:5000" in sales.meta_lists.sources.
 */
export const enquiryOptions = {
  status: ["OPEN", "WON", "LOST", "UNQUALIFIED", "FALSE", "NOCONNECT"],
  label: ["new", "hot", "related", "just"],
  source: ["AD", "REFERRED", "SOCIAL", "OTHER"],
  item: ["ASKED", "BOUGHT", "DIFFERENT", "CANT", "CHOSE", "WAITING", "QUIET"],
} as const;
export const customerOptions = { times: ["1", "2"], recent: ["in", "out"] } as const;
/** "Bought recently" means within this many days. */
export const recentDays = 90;

function enquiryTest(group: string, value: string): SQL | null {
  if (group === "status") {
    // Couldn't connect: closed as unreachable, or never reached after a try that didn't connect (any reason).
    if (value === "NOCONNECT") return sql`(e.status = 'NOREPLY' or (e.first_contact_at is null and exists (select 1 from enquiries.enquiry_events v where v.enquiry_id = e.id and v.action like 'Couldn''t connect%')))`;
    return (enquiryOptions.status as readonly string[]).includes(value) ? sql`e.status = ${value}` : null;
  }
  if (group === "label") return value === "new" ? sql`(e.status = 'OPEN' and e.label is null)` : (enquiryOptions.label as readonly string[]).includes(value) ? sql`e.label = ${value}` : null;
  if (group === "source") return (enquiryOptions.source as readonly string[]).includes(value) ? sql`e.source = ${value}` : null;
  if (group === "item") return (enquiryOptions.item as readonly string[]).includes(value) ? sql`exists (select 1 from enquiries.enquiry_items i where i.enquiry_id = e.id and i.result = ${value})` : null;
  return null;
}

function customerTest(group: string, value: string, centerId: string): SQL | null {
  const recent = new Date(Date.now() - recentDays * 86_400_000).toISOString();
  if (group === "tier") return /^[0-9a-f-]{36}$/.test(value)
    ? sql`${value} = (select t.id::text from org.value_tiers t where t.center_id = ${centerId} and t.min_value <= b.spend order by t.min_value desc limit 1)` : null;
  if (group === "times") return value === "1" ? sql`b.n = 1` : value === "2" ? sql`b.n >= 2` : null;
  if (group === "recent") return value === "in" ? sql`b.last_at >= ${recent}` : value === "out" ? sql`b.last_at < ${recent}` : null;
  if (group === "spend") return /^\d{1,9}$/.test(value) && Number(value) > 0 ? sql`b.spend >= ${Number(value)}` : null;
  return null;
}

/** Ticks grouped: { enquiry: { status: [test, test] }, customer: { tier: [test] } }. Unknown keys are dropped. */
function grouped(keys: string[], centerId: string) {
  const enquiry = new Map<string, SQL[]>(), customer = new Map<string, SQL[]>();
  for (const key of keys) {
    const [group, value] = [key.slice(0, key.indexOf(":")), key.slice(key.indexOf(":") + 1)];
    const e = enquiryTest(group, value), c = e ? null : customerTest(group, value, centerId);
    if (e) enquiry.set(group, [...(enquiry.get(group) ?? []), e]);
    if (c) customer.set(group, [...(customer.get(group) ?? []), c]);
  }
  const all = (m: Map<string, SQL[]>) => sql.join([...m.values()].map(tests => sql`(${sql.join(tests, sql` or `)})`), sql` and `);
  return { enquiry: enquiry.size ? all(enquiry) : null, customer: customer.size ? all(customer) : null };
}

/** Enquiries at the center in the period and category (each row one enquiry, `e`). */
const enquiryBase = (centerId: string, since: string, cat: string | null, categoryName: string | null) => sql`
  from enquiries.enquiries e where e.center_id = ${centerId} and e.created_at >= ${since}
    and (${cat}::text is null or ${cat}::text = any (e.categories) or ${categoryName}::text = any (e.categories))`;
/** Customers who bought at the center in the period and category, with spend, purchases and last purchase (`b`). */
const customerBase = (centerId: string, since: string, cat: string | null, categoryName: string | null) => sql`
  from (select c.phone, sum(p.value)::bigint spend, count(*)::int n, max(p.bought_at) last_at
    from sales.purchases p join sales.customers c on c.id = p.customer_id
    where p.center_id = ${centerId} and p.bought_at >= ${since}
      and (${cat}::text is null or ${cat}::text = any (p.categories) or ${categoryName}::text = any (p.categories))
    group by c.phone) b`;

/** Who a custom audience holds now: scrambled phone, as for any list. Nobody when nothing valid is ticked. */
export function custom(list: { center_id: string; sources: string[]; category_id: string | null; days: number }, categoryName: string | null) {
  const since = new Date(Date.now() - list.days * 86_400_000).toISOString();
  const g = grouped(list.sources, list.center_id);
  const parts = [
    g.enquiry && sql`select e.phone ${enquiryBase(list.center_id, since, list.category_id, categoryName)} and ${g.enquiry}`,
    g.customer && sql`select b.phone ${customerBase(list.center_id, since, list.category_id, categoryName)} where ${g.customer}`,
  ].filter((x): x is SQL => Boolean(x));
  if (!parts.length) return sql`select null::text phone_hash, null::bigint value where false`;
  return sql`select distinct enquiries.enq_phone_hash(x.phone) phone_hash, null::bigint value from (${sql.join(parts, sql` intersect `)}) x where ${allowed(sql`x.phone`)}`;
}

/** How many people each tick holds on its own (two scans: enquiries, customers). Keys as stored. */
export function customCounts(list: { center_id: string; category_id: string | null; days: number }, categoryName: string | null, tierIds: string[]) {
  const since = new Date(Date.now() - list.days * 86_400_000).toISOString();
  const pairs = (keys: string[], test: (group: string, value: string) => SQL | null, phone: SQL) => sql.join(keys.map(k => {
    const t = test(k.slice(0, k.indexOf(":")), k.slice(k.indexOf(":") + 1))!;
    return sql`${k}::text, count(distinct ${phone}) filter (where ${t})`;
  }), sql`, `);
  const eKeys = Object.entries(enquiryOptions).flatMap(([g, vs]) => vs.map(v => `${g}:${v}`));
  const cKeys = [...tierIds.map(id => `tier:${id}`), ...Object.entries(customerOptions).flatMap(([g, vs]) => vs.map(v => `${g}:${v}`))];
  return sql`select
    (select jsonb_build_object(${pairs(eKeys, enquiryTest, sql`e.phone`)}) ${enquiryBase(list.center_id, since, list.category_id, categoryName)} and ${allowed(sql`e.phone`)}) enquiry,
    (select jsonb_build_object(${pairs(cKeys, (g, v) => customerTest(g, v, list.center_id), sql`b.phone`)}) ${customerBase(list.center_id, since, list.category_id, categoryName)} where ${allowed(sql`b.phone`)}) customer`;
}

/** The keys a custom audience may store, for checking what the screen sends. */
export const customKeyValid = (key: string, centerId: string) => {
  const i = key.indexOf(":");
  if (i < 1) return false;
  const [group, value] = [key.slice(0, i), key.slice(i + 1)];
  return Boolean(enquiryTest(group, value) ?? customerTest(group, value, centerId));
};

type Db = ReturnType<typeof getDb>;
type Row = Record<string, unknown>;
const rows = async <T = Row>(query: SQL, db: Pick<Db, "execute"> = getDb()) => (await db.execute(query)) as unknown as T[];

/** A center is ready for lists once its ad account and key are saved and "Send results to Meta" is on (center → Meta Ads). */
export const metaReady = async (centerId: string) => Boolean((await rows(sql`select 1 from meta_ads.center_accounts a join meta_ads.meta_ad_stores s on s.store_id = a.store_id
  where a.center_id = ${centerId} and s.ad_account_id is not null and s.offline_key_cipher is not null and s.send_enabled`)).length);

type ListRow = { kind: string; center_id: string; tier_id: string | null; enabled: boolean; label: string | null; scope: string | null; category_id: string | null; days: number | null; sources?: string[] | null };

/** Nobody may be sent: marked do-not-contact, kept out of Meta ads, or opted out. `phone` is the stored number. */
const allowed = (phone: SQL) => sql`enquiries.enq_phone_hash(${phone}) is not null
  and not exists (select 1 from enquiries.meta_ad_opt_outs o where o.phone_key = ${phone})
  and not exists (select 1 from enquiries.enquiries kept_out where kept_out.phone = ${phone} and (kept_out.dnc or kept_out.meta_out))`;

/**
 * Who a labelled audience holds, from the center's sales and enquiries:
 *   * customers (someone with a purchase at the center): bought in the category (or any) within the period; High value
 *     spent at least the center's top value tier in the period, Low value less than its second tier; At risk bought
 *     there twice or more and nothing for `atRiskQuietDays` days; Disengaged bought there before but not in the period;
 *   * leads (someone who enquired at the center and never bought there): Qualified are open Hot or Related enquiries,
 *     Disqualified are those closed as not qualified or false, or marked Just looking; Enquired-didn't-buy is anyone else.
 */
export function labelled(list: { center_id: string; label: string; category_id: string | null; days: number }, categoryName: string | null) {
  const since = new Date(Date.now() - list.days * 86_400_000).toISOString();
  const quiet = new Date(Date.now() - atRiskQuietDays * 86_400_000).toISOString();
  const center = list.center_id, cat = list.category_id;
  if (metaLabels[list.label as MetaLabel]?.group === "customers") {
    const tiers = sql`(select coalesce(max(min_value), 0) as top_min, (select min_value from org.value_tiers where center_id = ${center} order by min_value offset 1 limit 1) as next_min from org.value_tiers where center_id = ${center})`;
    const who = {
      HIGH_VALUE_CUSTOMERS: sql`b.recent and b.spend >= t.top_min and t.top_min > 0`,
      LOW_VALUE_CUSTOMERS: sql`b.recent and b.spend < t.next_min`,
      GENERAL_CUSTOMERS: sql`b.recent`,
      AT_RISK: sql`b.n_hit >= 2 and b.last_at < ${quiet} and b.last_at >= ${since}`,
      DISENGAGED: sql`not b.recent and b.last_at < ${since}`,
    }[list.label as "AT_RISK"];
    return sql`
      select distinct enquiries.enq_phone_hash(c.phone) phone_hash, null::bigint value from (
        select p.customer_id, coalesce(sum(p.value) filter (where p.bought_at >= ${since}), 0)::bigint spend,
          count(*) filter (where k.hit) as n_hit, max(p.bought_at) filter (where k.hit) as last_at, bool_or(k.hit and p.bought_at >= ${since}) as recent
        from sales.purchases p cross join lateral (select ${cat}::text is null or ${cat}::text = any (p.categories) as hit) k
        where p.center_id = ${center} group by p.customer_id having bool_or(k.hit)) b
      cross join ${tiers} t join sales.customers c on c.id = b.customer_id
      where ${who} and ${allowed(sql`c.phone`)}`;
  }
  const who = {
    QUALIFIED_LEADS: sql`e.status = 'OPEN' and (e.label in ('hot', 'related') or e.qualified_at is not null)`,
    DISQUALIFIED_LEADS: sql`(e.status in ('UNQUALIFIED', 'FALSE') or (e.status = 'OPEN' and e.label = 'just'))`,
    ENGAGED_USERS: sql`e.status <> 'WON'`,
  }[list.label as "QUALIFIED_LEADS"];
  return sql`
    select distinct enquiries.enq_phone_hash(e.phone) phone_hash, null::bigint value from enquiries.enquiries e
    where e.center_id = ${center} and e.created_at >= ${since} and ${who}
      and (${cat}::text is null or ${cat}::text = any (e.categories) or ${categoryName}::text = any (e.categories))
      and not exists (select 1 from sales.purchases p join sales.customers c on c.id = p.customer_id where p.center_id = ${center} and c.phone = e.phone)
      and ${allowed(sql`e.phone`)}`;
}

/** The people one list should hold now: scrambled phone (and 12-month spend for the value-based list). */
function wanted(list: ListRow, categoryName: string | null) {
  const nobody = sql`select null::text phone_hash, null::bigint value where false`;
  // A switched-off list, or one whose tier or category was deleted, should hold nobody: it is emptied in Meta.
  if (!list.enabled || (list.kind === "TIER" && !list.tier_id) || (list.kind !== "TIER" && list.kind !== "VALUE" && list.scope === "CATEGORY" && !list.category_id)) return nobody;
  if (list.kind === "CUSTOM") return custom({ center_id: list.center_id, sources: list.sources ?? [], category_id: list.category_id, days: list.days! }, categoryName);
  if (list.kind === "LABEL") return labelled({ center_id: list.center_id, label: list.label!, category_id: list.category_id, days: list.days! }, categoryName);
  // The center's Meta-ready people (audience.people): scrambled phone and 12-month spend, opt-outs already marked.
  return sql`
    select pe.phone_hash, pe.spend_12m value from audience.people pe
    where pe.institution_id = (select institution_id from org.centers where id = ${list.center_id}) and pe.center_id = ${list.center_id}
      and pe.spend_12m > 0 and not pe.opted_out
      ${list.kind === "TIER" ? sql`and ${list.tier_id} = (select t.id from org.value_tiers t where t.center_id = ${list.center_id} and t.min_value <= pe.spend_12m order by t.min_value desc limit 1)` : sql``}`;
}

async function graph(path: string, token: string, method: "POST" | "DELETE", body: Record<string, unknown>) {
  const response = await fetch(`${graphBase()}/${path}`, {
    method, headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(body), signal: AbortSignal.timeout(30_000),
  });
  const payload = await response.json().catch(() => ({})) as { id?: string; error?: { message?: string } };
  // Meta's own message, which never contains the key; cut short so a long one can't fill the screen.
  if (!response.ok) throw new Error((payload.error?.message ?? `Meta answered ${response.status}`).slice(0, 300));
  return payload;
}

/** A list that should no longer exist (its tier or category deleted, or removed on the Audience tab). */
const gone = (list: ListRow & { removing?: boolean }) => (list.kind === "TIER" && !list.tier_id) || ((list.kind === "LABEL" || list.kind === "CUSTOM") && list.scope === "CATEGORY" && !list.category_id);

/** Brings one list in step with who should be in it. Answers what happened, for the screen. */
async function syncList(listId: string, connection: { account: string; token: string }) {
  const db = getDb();
  const [list] = await rows<ListRow & { id: string; institution_id: string; meta_id: string | null; center: string; tier: string | null; category: string | null; name: string | null; lookalike: boolean; lookalike_id: string | null; created_meta: boolean }>(sql`
    update sales.meta_lists l set claimed_at = now() from org.centers c
    where l.id = ${listId} and c.id = l.center_id and (l.claimed_at is null or l.claimed_at < now() - interval '10 minutes')
    returning l.id, l.kind, l.center_id, c.institution_id, l.tier_id, l.enabled, l.meta_id, l.label, l.scope, l.category_id, l.days, l.name, l.lookalike, l.lookalike_id, to_jsonb(l.sources) sources,
      c.name center, (select label from org.value_tiers where id = l.tier_id) tier, (select name from org.categories where id = l.category_id) category,
      l.synced_at is null created_meta`);
  if (!list) return; // another run has it
  try {
    const [diff] = await rows<{ add: Array<[string, number]>; remove: string[]; want: number }>(sql`
      with want as materialized (${wanted(list, list.category)}),
      have as materialized (select phone_hash, value from sales.meta_list_members where institution_id = ${list.institution_id} and center_id = ${list.center_id} and list_id = ${list.id})
      select (select count(*)::int from want) want,
        coalesce((select jsonb_agg(jsonb_build_array(w.phone_hash, w.value)) from want w left join have h using (phone_hash)
          where h.phone_hash is null or (${list.kind} = 'VALUE' and h.value is distinct from w.value)), '[]') add,
        coalesce((select jsonb_agg(h.phone_hash) from have h where not exists (select 1 from want w where w.phone_hash = h.phone_hash)), '[]') remove`);
    const value = list.kind === "VALUE";
    let metaId = list.meta_id;
    let madeNow = false;
    if (!metaId && diff.add.length) {
      const label = list.kind === "LABEL" || list.kind === "CUSTOM" ? list.label : null;
      const name = (list.kind === "LABEL" || list.kind === "CUSTOM" ? list.name! : `${list.center} · ${value ? "Buyers by value" : list.tier}`).slice(0, 80);
      const created = await graph(`${connection.account}/customaudiences`, connection.token, "POST", {
        name, subtype: "CUSTOM", customer_file_source: "USER_PROVIDED_ONLY", ...(value ? { is_value_based: true } : {}),
        // One of Meta's labels, so Ads Manager files it under Customers or Engaged audiences and value rules can use it.
        ...(label ? { audience_labels: [label] } : {}),
        description: list.kind === "CUSTOM" ? `Custom audience${label ? "" : " to exclude from adverts"}, ${list.category ?? "all categories"}, last ${list.days} days, from AREX`
          : label ? `${metaLabels[label as MetaLabel].word}, ${list.category ?? "all categories"}, last ${list.days} days, from AREX`
          : value ? "Recent buyers with their 12-month spend, from AREX" : `Customers in the ${list.tier} value tier, from AREX`,
      });
      metaId = created.id ?? null;
      if (!metaId) throw new Error("Meta didn't return the new list's id.");
      madeNow = true;
      await db.execute(sql`update sales.meta_lists set meta_id = ${metaId} where id = ${list.id}`);
    }
    if (metaId) {
      // Each part is written down as soon as Meta has taken it, so a failure half way loses nothing.
      for (let i = 0; i < diff.remove.length; i += chunk) {
        const part = diff.remove.slice(i, i + chunk);
        await graph(`${metaId}/users`, connection.token, "DELETE", { payload: { schema: value ? "PHONE" : "PHONE_SHA256", data: part } });
        await db.execute(sql`delete from sales.meta_list_members where institution_id = ${list.institution_id} and center_id = ${list.center_id} and list_id = ${list.id} and phone_hash in ${part}`);
      }
      for (let i = 0; i < diff.add.length; i += chunk) {
        const part = diff.add.slice(i, i + chunk);
        await graph(`${metaId}/users`, connection.token, "POST", value
          ? { payload: { schema: ["PHONE", "LOOKALIKE_VALUE"], data: part.map(([hash, spend]) => [hash, Number(spend)]) } }
          : { payload: { schema: "PHONE_SHA256", data: part.map(([hash]) => hash) } });
        await db.execute(sql`
          insert into sales.meta_list_members (list_id, phone_hash, value, institution_id, center_id)
          select ${list.id}, x->>0, (x->>1)::bigint, ${list.institution_id}, ${list.center_id} from jsonb_array_elements(${JSON.stringify(part)}::text::jsonb) x
          on conflict (list_id, phone_hash, institution_id, center_id) do update set value = excluded.value`);
      }
    }
    if (gone(list)) { await db.execute(sql`delete from sales.meta_lists where id = ${list.id}`); return; }
    await db.execute(sql`update sales.meta_lists set sent = (select count(*)::int from sales.meta_list_members where institution_id = ${list.institution_id} and center_id = ${list.center_id} and list_id = ${list.id}),
      synced_at = now(), attempted_at = now(), failed = false, note = null, claimed_at = null where id = ${list.id}`);
    // The 1% Lookalike, once Meta holds enough people. Never in the run that made the list: Meta is still processing it.
    if (list.kind === "LABEL" && list.lookalike && list.enabled && !list.lookalike_id && metaId && !madeNow && diff.want >= metaMinimumPeople) {
      try {
        const made = await graph(`${connection.account}/customaudiences`, connection.token, "POST", {
          name: `${list.name} · Lookalike 1%`.slice(0, 80), subtype: "LOOKALIKE", origin_audience_id: metaId, lookalike_spec: JSON.stringify(lookalikeSpec()),
        });
        await db.execute(sql`update sales.meta_lists set lookalike_id = ${made.id ?? null}, lookalike_note = null where id = ${list.id}`);
      } catch (error) {
        await db.execute(sql`update sales.meta_lists set lookalike_note = ${error instanceof Error ? error.message : "Couldn't reach Meta."} where id = ${list.id}`);
      }
    }
  } catch (error) {
    const note = error instanceof Error ? error.message : "Couldn't reach Meta.";
    await db.execute(sql`update sales.meta_lists set attempted_at = now(), failed = true, note = ${note}, claimed_at = null where id = ${list.id}`);
  }
}

/** Every list that needs looking at (switched on, or still holding people), or one center's. For the daily job too. */
export async function syncMetaLists(centerId?: string) {
  const lists = await rows<{ id: string; center_id: string }>(sql`
    select l.id, l.center_id from sales.meta_lists l
    where (l.enabled or l.sent > 0 or (l.kind = 'TIER' and l.tier_id is null) or (l.kind in ('LABEL', 'CUSTOM') and l.scope = 'CATEGORY' and l.category_id is null))
      ${centerId ? sql`and l.center_id = ${centerId}` : sql``}
    order by l.attempted_at nulls first`);
  // Each center sends through its own ad account (some centers share one).
  const connections = new Map<string, Awaited<ReturnType<typeof centerConnection>>>();
  let sent = 0;
  for (const list of lists) {
    if (!connections.has(list.center_id)) connections.set(list.center_id, await centerConnection(list.center_id).catch(() => null));
    const connection = connections.get(list.center_id);
    if (connection) { await syncList(list.id, connection); sent++; }
  }
  return { lists: sent, skipped: lists.length - sent };
}

/** One list now (after it is made or switched), when the center can reach Meta. */
export async function syncOneList(listId: string, centerId: string) {
  const connection = await centerConnection(centerId);
  if (connection) await syncList(listId, connection);
}

/** Deletes a list in Meta (and its Lookalike). Meta answers 'not found' for one already gone, which is fine. */
export async function deleteInMeta(centerId: string, ids: Array<string | null>) {
  const connection = await centerConnection(centerId);
  if (!connection) return;
  for (const id of ids) if (id) await graph(id, connection.token, "DELETE", {}).catch(e => { if (!/not exist|not found|does not exist/i.test(String(e))) throw e; });
}

/* ---------------------------------------------------------------- the screen (administrators) */

/** One center's lists and the spread of 12-month spend, for live counts as the tier amounts are typed. */
export async function centerMeta(centerId: string, admin: boolean) {
  // [spend, how many customers spent exactly that]: no names or numbers, and far fewer rows than customers.
  const spends = (await rows<{ spend: number; n: number }>(sql`
    select spend_12m spend, count(*)::int n from sales.center_customers where center_id = ${centerId} and spend_12m > 0 group by spend_12m order by spend_12m`)).map(r => [Number(r.spend), r.n] as [number, number]);
  if (!admin) return { spends };
  const lists = await rows(sql`select id, kind, tier_id "tierId", enabled, sent, synced_at "syncedAt", failed, note from sales.meta_lists where center_id = ${centerId}`);
  return { spends, lists, ready: await metaReady(centerId) };
}

/** Switches one list on or off (administrators). Switching on sends it to Meta straight away. */
export async function setMetaList(user: SignedInUser, input: { centerId: string; kind: "TIER" | "VALUE"; tierId?: string; on: boolean }) {
  const access = await accessFor(user);
  if (!access.admin) throw new AppError("Only an administrator can do this.", 403);
  const [center] = await rows(sql`select id from org.centers where id = ${input.centerId}`);
  if (!center) throw new AppError("This center no longer exists.", 404);
  if (input.on && !(await metaReady(input.centerId))) throw new AppError("Switch on Send results to Meta in the center's Meta Ads settings first.", 409);
  if (input.kind === "TIER") {
    const [tier] = await rows(sql`select id from org.value_tiers where id = ${input.tierId ?? ""} and center_id = ${input.centerId}`);
    if (!tier) throw new AppError("This tier no longer exists. Reload and try again.", 409);
  }
  const tier = input.kind === "TIER" ? input.tierId! : null;
  const [existing] = await rows<{ id: string }>(sql`select id from sales.meta_lists where center_id = ${input.centerId} and kind = ${input.kind} and tier_id is not distinct from ${tier}`);
  const id = existing?.id ?? crypto.randomUUID();
  if (existing) await getDb().execute(sql`update sales.meta_lists set enabled = ${input.on} where id = ${id}`);
  else await getDb().execute(sql`insert into sales.meta_lists (id, center_id, kind, tier_id, enabled) values (${id}, ${input.centerId}, ${input.kind}, ${tier}, ${input.on})`);
  const connection = await centerConnection(input.centerId);
  if (connection) await syncList(id, connection);
  return {};
}

/** "Send now" for one center (administrators). */
export async function syncCenterNow(user: SignedInUser, centerId: string) {
  const access = await accessFor(user);
  if (!access.admin) throw new AppError("Only an administrator can do this.", 403);
  const [center] = await rows(sql`select id from org.centers where id = ${centerId}`);
  if (!center) throw new AppError("This center no longer exists.", 404);
  return syncMetaLists(centerId);
}
