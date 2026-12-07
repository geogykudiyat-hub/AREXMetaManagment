import { sql, type SQL } from "drizzle-orm";
import { getDb } from "@/db";
import { tierWindowDays } from "@/lib/customers";
import { centerConnection } from "@/lib/meta-ads";
import { accessFor } from "@/lib/org";
import { AppError, type SignedInUser } from "@/lib/session";

/**
 * Value-tier customer lists in Meta, one set per center (design option C):
 *   * one list per value tier ("Kochi · High value"), with the people whose 12-month spend there is in that tier;
 *   * one value-based list ("Kochi · Buyers by value") with every recent buyer and their spend as LOOKALIKE_VALUE, for
 *     Meta's value-based lookalikes.
 * Only scrambled phone numbers (SHA-256 of the number with its country code) and spend amounts leave the server. People
 * marked do-not-contact or kept out of Meta ads are never sent, and are taken out of a list they are already in.
 * Each run sends only the changes since the last (sales.meta_list_members remembers what Meta has).
 */

const graphVersion = process.env.META_GRAPH_VERSION || "v27.0";
/** Meta takes at most 10,000 people per request. */
const chunk = 10_000;
/** Meta won't show ads to a customer list smaller than this. */
export const metaMinimumPeople = 100;

type Db = ReturnType<typeof getDb>;
type Row = Record<string, unknown>;
const rows = async <T = Row>(query: SQL, db: Pick<Db, "execute"> = getDb()) => (await db.execute(query)) as unknown as T[];

/** A center is ready for lists once it is linked to an ad account with its key saved (Institutions Setup → center → Meta Ads). */
export const metaReady = async (centerId: string) => Boolean((await rows(sql`select 1 from meta_ads.center_accounts a join meta_ads.meta_ad_stores s on s.store_id = a.store_id
  where a.center_id = ${centerId} and s.ad_account_id is not null and s.offline_key_cipher is not null`)).length);

/** The people one list should hold now: scrambled phone and 12-month spend at the center. */
function wanted(list: { kind: string; center_id: string; tier_id: string | null; enabled: boolean }) {
  // A switched-off list, or one whose tier was deleted, should hold nobody: it is emptied in Meta.
  if (!list.enabled || (list.kind === "TIER" && !list.tier_id)) return sql`select null::text phone_hash, null::bigint value where false`;
  const since = new Date(Date.now() - tierWindowDays * 86_400_000).toISOString();
  return sql`
    select enquiries.enq_phone_hash(c.phone) phone_hash, s.spend value from (
      select customer_id, sum(value)::bigint spend from sales.purchases where center_id = ${list.center_id} and bought_at >= ${since} group by customer_id) s
    join sales.customers c on c.id = s.customer_id
    where s.spend > 0 and enquiries.enq_phone_hash(c.phone) is not null
      and not exists (select 1 from enquiries.meta_ad_opt_outs o where o.phone_key = c.phone)
      and not exists (select 1 from enquiries.enquiries e where e.phone = c.phone and (e.dnc or e.meta_out))
      ${list.kind === "TIER" ? sql`and ${list.tier_id} = (select t.id from org.value_tiers t where t.center_id = ${list.center_id} and t.min_value <= s.spend order by t.min_value desc limit 1)` : sql``}`;
}

async function graph(path: string, token: string, method: "POST" | "DELETE", body: Record<string, unknown>) {
  const response = await fetch(`https://graph.facebook.com/${graphVersion}/${path}`, {
    method, headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(body), signal: AbortSignal.timeout(30_000),
  });
  const payload = await response.json().catch(() => ({})) as { id?: string; error?: { message?: string } };
  // Meta's own message, which never contains the key; cut short so a long one can't fill the screen.
  if (!response.ok) throw new Error((payload.error?.message ?? `Meta answered ${response.status}`).slice(0, 300));
  return payload;
}

/** Brings one list in step with who should be in it. Answers what happened, for the screen. */
async function syncList(listId: string, connection: { account: string; token: string }) {
  const db = getDb();
  const [list] = await rows<{ id: string; kind: string; center_id: string; tier_id: string | null; enabled: boolean; meta_id: string | null; center: string; tier: string | null }>(sql`
    update sales.meta_lists l set claimed_at = now() from org.centers c
    where l.id = ${listId} and c.id = l.center_id and (l.claimed_at is null or l.claimed_at < now() - interval '10 minutes')
    returning l.id, l.kind, l.center_id, l.tier_id, l.enabled, l.meta_id, c.name center, (select label from org.value_tiers where id = l.tier_id) tier`);
  if (!list) return; // another run has it
  try {
    const [diff] = await rows<{ add: Array<[string, number]>; remove: string[]; want: number }>(sql`
      with want as materialized (${wanted(list)}),
      have as materialized (select phone_hash, value from sales.meta_list_members where list_id = ${list.id})
      select (select count(*)::int from want) want,
        coalesce((select jsonb_agg(jsonb_build_array(w.phone_hash, w.value)) from want w left join have h using (phone_hash)
          where h.phone_hash is null or (${list.kind} = 'VALUE' and h.value is distinct from w.value)), '[]') add,
        coalesce((select jsonb_agg(h.phone_hash) from have h where not exists (select 1 from want w where w.phone_hash = h.phone_hash)), '[]') remove`);
    const value = list.kind === "VALUE";
    let metaId = list.meta_id;
    if (!metaId && diff.add.length) {
      const name = `${list.center} · ${value ? "Buyers by value" : list.tier}`.slice(0, 80);
      const created = await graph(`${connection.account}/customaudiences`, connection.token, "POST", {
        name, subtype: "CUSTOM", customer_file_source: "USER_PROVIDED_ONLY", ...(value ? { is_value_based: true } : {}),
        description: value ? "Recent buyers with their 12-month spend, from AREX" : `Customers in the ${list.tier} value tier, from AREX`,
      });
      metaId = created.id ?? null;
      if (!metaId) throw new Error("Meta didn't return the new list's id.");
      await db.execute(sql`update sales.meta_lists set meta_id = ${metaId} where id = ${list.id}`);
    }
    if (metaId) {
      // Each part is written down as soon as Meta has taken it, so a failure half way loses nothing.
      for (let i = 0; i < diff.remove.length; i += chunk) {
        const part = diff.remove.slice(i, i + chunk);
        await graph(`${metaId}/users`, connection.token, "DELETE", { payload: { schema: "PHONE", data: part } });
        await db.execute(sql`delete from sales.meta_list_members where list_id = ${list.id} and phone_hash in ${part}`);
      }
      for (let i = 0; i < diff.add.length; i += chunk) {
        const part = diff.add.slice(i, i + chunk);
        await graph(`${metaId}/users`, connection.token, "POST", value
          ? { payload: { schema: ["PHONE", "LOOKALIKE_VALUE"], data: part.map(([hash, spend]) => [hash, Number(spend)]) } }
          : { payload: { schema: "PHONE", data: part.map(([hash]) => hash) } });
        await db.execute(sql`
          insert into sales.meta_list_members (list_id, phone_hash, value)
          select ${list.id}, x->>0, (x->>1)::bigint from jsonb_array_elements(${JSON.stringify(part)}::text::jsonb) x
          on conflict (list_id, phone_hash) do update set value = excluded.value`);
      }
    }
    if (list.kind === "TIER" && !list.tier_id) await db.execute(sql`delete from sales.meta_lists where id = ${list.id}`);
    else await db.execute(sql`update sales.meta_lists set sent = (select count(*)::int from sales.meta_list_members where list_id = ${list.id}),
      synced_at = now(), attempted_at = now(), failed = false, note = null, claimed_at = null where id = ${list.id}`);
  } catch (error) {
    const note = error instanceof Error ? error.message : "Couldn't reach Meta.";
    await db.execute(sql`update sales.meta_lists set attempted_at = now(), failed = true, note = ${note}, claimed_at = null where id = ${list.id}`);
  }
}

/** Every list that needs looking at (switched on, or still holding people), or one center's. For the daily job too. */
export async function syncMetaLists(centerId?: string) {
  const lists = await rows<{ id: string; center_id: string }>(sql`
    select l.id, l.center_id from sales.meta_lists l where (l.enabled or l.sent > 0 or (l.kind = 'TIER' and l.tier_id is null)) ${centerId ? sql`and l.center_id = ${centerId}` : sql``}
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

/* ---------------------------------------------------------------- the screen (administrators) */

/** One center's lists and the spread of 12-month spend, for live counts as the tier amounts are typed. */
export async function centerMeta(centerId: string, admin: boolean) {
  const since = new Date(Date.now() - tierWindowDays * 86_400_000).toISOString();
  // [spend, how many customers spent exactly that]: no names or numbers, and far fewer rows than customers.
  const spends = (await rows<{ spend: number; n: number }>(sql`
    select spend, count(*)::int n from (select customer_id, sum(value)::bigint spend from sales.purchases where center_id = ${centerId} and bought_at >= ${since} group by customer_id) s
    where spend > 0 group by spend order by spend`)).map(r => [Number(r.spend), r.n] as [number, number]);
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
  if (input.on && !(await metaReady(input.centerId))) throw new AppError("Link this center to an ad account and save its key (Meta Ads tab) first.", 409);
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
