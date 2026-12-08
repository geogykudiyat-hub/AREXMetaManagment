import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { sql, type SQL } from "drizzle-orm";
import { getDb } from "@/db";
import { accessFor, viewCenterIds } from "@/lib/org";
import { AppError, type SignedInUser } from "@/lib/session";
import {
  advertReport, graphVersion, indiaRange, lookalikeMinimum, lookalikeSpec, maxEventAgeDays, outcomeOf, purchaseEvent, redact, testEvent,
  type InsightRow, type ResultForEvent,
} from "@/lib/meta-rules";

/**
 * Meta Ads, per center (design option A, following the user's Meta Ads framework of 7 Dec 2026).
 *
 * An ad account connection (meta_ads.meta_ad_stores) is its own record; centers are linked to one in
 * meta_ads.center_accounts, so some centers share an ad account and others have their own.
 *
 *   * A sale counts as an advert sale when it comes from a won enquiry whose source is Ad. Each one is sent to the
 *     center's ad account as a Purchase: only a scrambled phone, the scrambled country, the time and the amount.
 *   * Each ad account keeps one customer list in Meta (everyone who bought at its centers, or only advert buyers), and
 *     a 1% Lookalike once the list has 100 people.
 *   * Meta's own per-advert figures are read back and kept 10 minutes in the database.
 *
 * Who sees what, from the signed-in person only:
 *   * Administrators: everything, and they alone set up, switch on, send again and see the Audience.
 *   * Managers: Flow, Report and By Advert for the centers they manage. Sales staff: nothing.
 * The Meta key is encrypted with META_ADS_SECRET, never sent to a browser, never put in a URL, and cut out of every
 * message shown or logged.
 */

type Row = Record<string, unknown>;
const rows = async <T = Row>(query: SQL) => (await getDb().execute(query)) as unknown as T[];
const run = (query: SQL) => getDb().execute(query);

/* ---------------------------------------------------------------- the key */

function secretKey() {
  const secret = process.env.META_ADS_SECRET ?? "";
  if (secret.length < 32) throw new AppError("The server can't store Meta keys yet: add META_ADS_SECRET (32 characters or more) in Vercel → Project → Settings → Environment Variables, then redeploy.", 503);
  return createHash("sha256").update(secret).digest();
}
/** "v1." + base64 iv, tag and ciphertext. */
function encrypt(plain: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", secretKey(), iv);
  const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64"), cipher.getAuthTag().toString("base64"), body.toString("base64")].join(".");
}
/** For the server's own calls to Meta only. Never return this to a request. Reads the older "v1:" form too. */
export function decryptMetaKey(stored: string) {
  let iv: Buffer, tag: Buffer, body: Buffer;
  if (stored.startsWith("v1.")) {
    const [, a, b, c] = stored.split(".");
    iv = Buffer.from(a, "base64"); tag = Buffer.from(b, "base64"); body = Buffer.from(c, "base64");
  } else {
    const raw = Buffer.from(stored.replace(/^v1:/, ""), "base64");
    iv = raw.subarray(0, 12); tag = raw.subarray(12, 28); body = raw.subarray(28);
  }
  const decipher = createDecipheriv("aes-256-gcm", secretKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(body), decipher.final()]).toString("utf8");
}

/* ---------------------------------------------------------------- talking to Meta */

/** In development only, META_GRAPH_URL points the app at a stand-in Meta. */
export const standIn = () => process.env.NODE_ENV !== "production" && Boolean(process.env.META_GRAPH_URL);
export const graphBase = () => (standIn() ? process.env.META_GRAPH_URL!.replace(/\/$/, "") : "https://graph.facebook.com") + "/" + graphVersion;

type GraphError = { code?: number; message?: string; error_user_msg?: string };
type GraphAnswer<T> = { http?: number; body?: T & { error?: GraphError }; error?: GraphError | null; network?: "not_opened" | "dropped" };
const notOpened = new Set(["ENOTFOUND", "ECONNREFUSED", "EHOSTUNREACH", "ENETUNREACH", "EAI_AGAIN", "UND_ERR_CONNECT_TIMEOUT"]);

/** One call. The key goes only in the Authorization header; answers never throw, so each caller decides. */
async function graph<T = Row>(token: string, method: "GET" | "POST" | "DELETE", path: string, body?: unknown, query: Record<string, string> = {}): Promise<GraphAnswer<T>> {
  const url = `${graphBase()}/${path}${Object.keys(query).length ? "?" + new URLSearchParams(query) : ""}`;
  try {
    const response = await fetch(url, {
      method, headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(15_000), cache: "no-store",
    });
    const payload = await response.json().catch(() => ({})) as T & { error?: GraphError };
    const error = payload?.error ? { ...payload.error, message: redact(payload.error.message ?? "", token), error_user_msg: redact(payload.error.error_user_msg ?? "", token) } : null;
    return { http: response.status, body: payload, error: response.ok ? null : error ?? { message: `Meta answered ${response.status}` } };
  } catch (e) {
    const code = (e as { cause?: { code?: string } })?.cause?.code ?? "";
    return { network: notOpened.has(code) ? "not_opened" : "dropped", error: { message: "Couldn't reach Meta." } };
  }
}
const words = (a: GraphAnswer<unknown>) => (a.error?.error_user_msg || a.error?.message || "Meta didn't answer.").slice(0, 300);

/* ---------------------------------------------------------------- who may see what */

export type Scope = { admin: boolean; centers: string[] };

/** The centers this person may see in Meta Ads. Sales staff get a 403. */
export async function scopeFor(user: SignedInUser): Promise<Scope> {
  const access = await accessFor(user);
  // An administrator's chosen institution or center narrows the list (lib/org.ts viewCenterIds).
  if (access.admin) return { admin: true, centers: await viewCenterIds(user) ?? (await rows<{ id: string }>(sql`select id from org.centers`)).map(r => r.id) };
  const managed = [...access.centers].filter(([, role]) => role === "manager").map(([id]) => id);
  if (!managed.length) throw new AppError("Only an administrator or a center manager can open Meta Ads.", 403);
  return { admin: false, centers: managed };
}
export function needCenter(scope: Scope, centerId: string) {
  if (!scope.centers.includes(centerId)) throw new AppError("This center isn't one of yours.", 403);
  return centerId;
}
export function needAdmin(scope: Scope) {
  if (!scope.admin) throw new AppError("Only an administrator can do this.", 403);
}
async function storeOf(centerId: string) {
  const [row] = await rows<{ store_id: string }>(sql`select store_id from meta_ads.center_accounts where center_id = ${centerId}`);
  return row?.store_id ?? null;
}
async function needStore(storeId: string) {
  const [row] = await rows(sql`select store_id from meta_ads.meta_ad_stores where store_id = ${storeId}`);
  if (!row) throw new AppError("This ad account no longer exists. Reload and try again.", 404);
  return storeId;
}
export const audit = (storeId: string | null, actor: number, action: string, detail: Row = {}) =>
  run(sql`insert into meta_ads.meta_ad_audit (store_id, actor, action, detail) values (${storeId}, ${actor}, ${action}, ${JSON.stringify(detail)}::jsonb)`);

/** Tables missing (the migration not run yet) becomes a plain 503 instead of a crash. */
export async function guard<T>(work: () => Promise<T>) {
  try { return await work(); } catch (e) {
    const code = (e as { code?: string; cause?: { code?: string } })?.code ?? (e as { cause?: { code?: string } })?.cause?.code;
    if (code === "42P01" || code === "42703") throw new AppError("Meta Ads isn't ready yet: run npm run db:migrate.", 503);
    throw e;
  }
}

/* ---------------------------------------------------------------- reading */

/** The centers for the picker, with each one's ad account state. Administrators also get every ad account (to share). */
export const metaCenters = (user: SignedInUser) => guard(async () => {
  const scope = await scopeFor(user);
  if (!scope.centers.length) return { admin: scope.admin, centers: [] };
  const list = await rows(sql`
    select c.id, c.name, c.code, i.name institution, s.store_id "storeId", s.name account,
      case when s.store_id is null or s.ad_account_id is null or s.offline_dataset_id is null or s.offline_key_cipher is null then 'none'
        when not s.send_enabled then 'off' else 'on' end state
    from org.centers c join org.institutions i on i.id = c.institution_id
    left join meta_ads.center_accounts a on a.center_id = c.id left join meta_ads.meta_ad_stores s on s.store_id = a.store_id
    where c.id in ${scope.centers} and c.active order by i.name, c.name`);
  return { admin: scope.admin, centers: list };
});

const storeColumns = sql`s.store_id, s.name, s.send_enabled, s.enabled_at, s.ad_account_id, s.offline_dataset_id, s.offline_key_cipher is not null key_saved,
  s.offline_key_saved_at, s.audience_enabled, s.audience_name, s.audience_who, s.audience_id is not null audience_made, s.lookalike_id is not null lookalike,
  s.audience_synced_at, s.audience_attempted_at, s.audience_failed, s.audience_count, s.audience_added, s.audience_removed, s.audience_note,
  s.lookalike_tried_at, s.lookalike_note, s.sender_ran_at`;

/** Flow: one center's last 24 hours, the sender, its ad account, and what needs a look. */
export const metaFlow = (user: SignedInUser, centerId: string) => guard(async () => {
  const scope = await scopeFor(user);
  needCenter(scope, centerId);
  const storeId = await storeOf(centerId);
  const [store] = storeId ? await rows(sql`select ${storeColumns} from meta_ads.meta_ad_stores s where s.store_id = ${storeId}`) : [];
  const [figures] = await rows(sql`
    select count(*) filter (where stage = 'first_order' and created_at >= now() - interval '24 hours')::int first,
      count(*) filter (where stage = 'repeat_order' and created_at >= now() - interval '24 hours')::int repeat,
      count(*) filter (where status = 'sent' and sent_at >= now() - interval '24 hours')::int accepted,
      count(*) filter (where status = 'waiting')::int waiting, count(*) filter (where status = 'held')::int held,
      count(*) filter (where status in ('refused', 'unconfirmed') and created_at >= now() - interval '30 days')::int refused,
      max(sent_at) last_sent
    from meta_ads.meta_ad_results where center_id = ${centerId}`);
  const connected = Boolean(store?.ad_account_id && store?.offline_dataset_id && store?.key_saved);
  const sending = connected && Boolean(store?.send_enabled);
  const attention = Number(figures.held) + Number(figures.refused);
  // Audiences now live on the Audience tab (sales.meta_lists), kept up to date while sending is on.
  const [lists] = await rows<{ on: number; failed: number; synced_at: string | null; note: string | null }>(sql`
    select count(*) filter (where enabled)::int "on", count(*) filter (where enabled and failed)::int failed, max(synced_at) synced_at,
      (array_agg(note order by attempted_at desc) filter (where enabled and failed))[1] note
    from sales.meta_lists where center_id = ${centerId}`);
  const hourly = store?.sender_ran_at && Date.now() - new Date(String(store.sender_ran_at)).getTime() < 2 * 3_600_000;
  const checks = [
    { label: "Sending switched on", ok: sending },
    { label: "Offline dataset and key saved", ok: Boolean(store?.offline_dataset_id && store?.key_saved) },
    { label: "Ad account ID saved", ok: Boolean(store?.ad_account_id) },
    { label: figures.last_sent ? `Last purchase accepted ${agoWords(figures.last_sent)}` : "No purchase accepted yet", ok: Boolean(figures.last_sent), optional: !figures.last_sent },
    { label: store?.sender_ran_at ? `Update ran ${agoWords(store.sender_ran_at)}` : "Update hasn't run yet", ok: Boolean(hourly), optional: !store?.sender_ran_at },
    { label: lists.on ? lists.failed ? `${lists.failed} ${lists.failed === 1 ? "audience" : "audiences"} didn't update` : `Audiences updated ${agoWords(lists.synced_at)}` : "No audience switched on", ok: Boolean(lists.on) && !lists.failed, optional: !lists.on },
  ];
  const issues: Array<{ text: string; action: "report" | "setup" | "audience" | "none" }> = [];
  if (!connected) issues.push({ text: store ? "The ad account isn't fully set up." : "This center isn't linked to an ad account.", action: "setup" });
  else if (!sending) issues.push({ text: "Sending results to Meta is switched off, so no purchase or audience goes to Meta.", action: "setup" });
  if (attention) issues.push({ text: `${attention} ${attention === 1 ? "result needs" : "results need"} a look.`, action: "report" });
  if (lists.failed) issues.push({ text: `An audience didn't update: ${lists.note ?? "Meta refused it"}.`, action: "audience" });
  // Managers see the flow, not the set-up: set-up issues become a plain note for them.
  const shownIssues = scope.admin ? issues : issues.map(i => i.action === "setup" ? { text: `${i.text} An administrator sets this up.`, action: "none" as const } : i);
  return {
    admin: scope.admin, centerId,
    account: store ? { name: store.name, adAccount: store.ad_account_id, state: !connected ? "Not set up" : sending ? "Working · offline updates" : "Switched off", lastSent: figures.last_sent, audienceAt: lists.synced_at, audiencesOn: lists.on } : null,
    sending, figures, attention,
    band: !sending ? "off" : attention || lists.failed ? "attention" : "ok",
    issues: shownIssues, setupNeeded: !connected || !sending, checks,
    quiet: !store?.sender_ran_at || Date.now() - new Date(String(store.sender_ran_at)).getTime() > 5 * 60_000,
  };
});

/** "2 h ago", for the checks. */
function agoWords(at: unknown) {
  if (!at) return "never";
  const minutes = Math.round((Date.now() - new Date(String(at)).getTime()) / 60_000);
  return minutes < 1 ? "just now" : minutes < 60 ? `${minutes} min ago` : minutes < 1440 ? `${Math.round(minutes / 60)} h ago` : `${Math.round(minutes / 1440)} d ago`;
}

const statusFilter = { all: sql`true`, attention: sql`r.status in ('refused', 'unconfirmed', 'held')`, waiting: sql`r.status = 'waiting'`, sent: sql`r.status = 'sent'` } as const;
export type ReportQuery = { centerId: string; days: 7 | 30 | 90; filter: keyof typeof statusFilter; q?: string; offset: number };
const optedOut = sql`exists (select 1 from enquiries.meta_ad_opt_outs o where enquiries.enq_phone_hash(o.phone_key) = r.phone_hash)`;

/** Report: totals per stage, then 25 results at a time. Results are shown by order number only, never by phone. */
export const metaReport = (user: SignedInUser, query: ReportQuery) => guard(async () => {
  const scope = await scopeFor(user);
  needCenter(scope, query.centerId);
  const since = new Date(Date.now() - query.days * 86_400_000).toISOString();
  const search = (query.q ?? "").trim().replace(/[\\%_]/g, m => "\\" + m);
  const where = sql`r.center_id = ${query.centerId} and r.occurred_at >= ${since} ${search ? sql`and r.order_no ilike ${"%" + search + "%"}` : sql``}`;
  const stages = await rows(sql`
    select stage, count(*)::int n, coalesce(sum(value_minor), 0)::bigint value,
      count(*) filter (where status = 'sent')::int sent, count(*) filter (where status = 'waiting')::int waiting,
      count(*) filter (where status in ('refused', 'unconfirmed', 'held'))::int attention
    from meta_ads.meta_ad_results r where ${where} group by stage`);
  const list = await rows(sql`
    select r.id, r.order_no, r.stage, r.status, r.value_minor, r.occurred_at, ${optedOut} opted_out
    from meta_ads.meta_ad_results r where ${where} and ${statusFilter[query.filter]}
    order by r.occurred_at desc, r.id limit 26 offset ${query.offset}`);
  return { stages, rows: list.slice(0, 25), more: list.length > 25 };
});

/** One result and the other results for the same person (at centers this person may see). */
export const metaResult = (user: SignedInUser, centerId: string, id: string) => guard(async () => {
  const scope = await scopeFor(user);
  needCenter(scope, centerId);
  const [result] = await rows(sql`
    select r.id, r.order_no, r.stage, r.status, r.note, r.attempts, r.value_minor, r.currency, r.occurred_at, r.created_at, r.sent_at, r.phone_hash, ${optedOut} opted_out
    from meta_ads.meta_ad_results r where r.id = ${id} and r.center_id = ${centerId}`);
  if (!result) throw new AppError("This result isn't here any more.", 404);
  const journey = await rows(sql`
    select r.id, r.order_no, r.stage, r.status, r.value_minor, r.occurred_at from meta_ads.meta_ad_results r
    where r.phone_hash = ${String(result.phone_hash)} and r.id <> ${id} and r.center_id in ${scope.centers} order by r.occurred_at desc limit 20`);
  const { phone_hash: _hidden, ...shown } = result;
  void _hidden;
  return { result: shown, journey, canSendAgain: scope.admin && !result.opted_out && ["refused", "held", "unconfirmed"].includes(String(result.status)) };
});

/** By Advert: Meta's figures for the center's ad account, kept 10 minutes in the database. */
export const metaAdverts = (user: SignedInUser, centerId: string, days: 7 | 30 | 90, refresh: boolean) => guard(async () => {
  const scope = await scopeFor(user);
  needCenter(scope, centerId);
  const storeId = await storeOf(centerId);
  const [store] = storeId ? await rows<{ account: string | null; cipher: string | null; name: string }>(sql`select ad_account_id account, offline_key_cipher cipher, name from meta_ads.meta_ad_stores where store_id = ${storeId}`) : [];
  if (!store?.account || !store.cipher) return { ready: false as const };
  // Which other centers share the ad account: names for administrators, only "other centers" for managers (they may
  // belong to another institution).
  const others = (await rows<{ name: string }>(sql`select c.name from meta_ads.center_accounts a join org.centers c on c.id = a.center_id where a.store_id = ${storeId} and a.center_id <> ${centerId} order by c.name`)).map(r => r.name);
  const shared = scope.admin ? others : others.length ? [`${others.length} other ${others.length === 1 ? "center" : "centers"}`] : [];
  const [cached] = await rows<{ body: Row; fetched_at: string }>(sql`select body, fetched_at from meta_ads.meta_ad_insights where store_id = ${storeId} and days = ${days} and fetched_at > now() - interval '10 minutes'`);
  if (cached && !refresh) return { ready: true as const, account: store.name, shared, fetchedAt: cached.fetched_at, ...(cached.body as ReturnType<typeof advertReport>) };
  const token = decryptMetaKey(store.cipher);
  const { since, until } = indiaRange(days);
  const found: InsightRow[] = [];
  let after: string | undefined;
  for (let page = 0; page < 5; page++) {
    const answer = await graph<{ data?: InsightRow[]; paging?: { cursors?: { after?: string }; next?: string } }>(token, "GET", `${store.account}/insights`, undefined, {
      level: "ad", fields: "campaign_name,adset_name,ad_name,ad_id,spend,actions,action_values", time_range: JSON.stringify({ since, until }), limit: "100", ...(after ? { after } : {}),
    });
    if (answer.error) throw new AppError(`Meta didn't give the advert figures: ${words(answer)}`, 502);
    found.push(...(answer.body?.data ?? []));
    after = answer.body?.paging?.next ? answer.body.paging.cursors?.after : undefined;
    if (!after) break;
  }
  const report = advertReport(found);
  await run(sql`insert into meta_ads.meta_ad_insights (store_id, days, fetched_at, body) values (${storeId}, ${days}, now(), ${JSON.stringify(report)}::jsonb)
    on conflict (store_id, days) do update set fetched_at = now(), body = excluded.body`);
  return { ready: true as const, account: store.name, shared, fetchedAt: new Date().toISOString(), ...report };
});

/** The people the customer audience should hold now: scrambled phones of buyers at the account's centers. */
function audiencePeople(storeId: string, who: string) {
  return sql`
    select distinct enquiries.enq_phone_hash(c.phone) phone_hash
    from sales.purchases p join sales.customers c on c.id = p.customer_id
    join meta_ads.center_accounts a on a.center_id = p.center_id and a.store_id = ${storeId}
    where enquiries.enq_phone_hash(c.phone) is not null
      ${who === "ADS" ? sql`and exists (select 1 from enquiries.enquiries e where e.id = p.enquiry_id and e.source = 'AD')` : sql``}
      and not exists (select 1 from enquiries.meta_ad_opt_outs o where o.phone_key = c.phone)
      and not exists (select 1 from enquiries.enquiries e where e.phone = c.phone and (e.dnc or e.meta_out))`;
}

/** Audience (administrators): the list, its update, the Lookalike, and advert sales accepted in the last 7 days. */
export const metaAudience = (user: SignedInUser, centerId: string) => guard(async () => {
  const scope = await scopeFor(user);
  needAdmin(scope);
  needCenter(scope, centerId);
  const storeId = await storeOf(centerId);
  if (!storeId) return { ready: false as const };
  const [store] = await rows(sql`select ${storeColumns} from meta_ads.meta_ad_stores s where s.store_id = ${storeId}`);
  const [counts] = await rows<{ all: number; ads: number; accepted: number }>(sql`
    select (select count(*)::int from (${audiencePeople(storeId, "ALL")}) x) "all", (select count(*)::int from (${audiencePeople(storeId, "ADS")}) y) ads,
      (select count(*)::int from meta_ads.meta_ad_results where store_id = ${storeId} and status = 'sent' and sent_at >= now() - interval '7 days') accepted`);
  const centers = (await rows<{ name: string }>(sql`select c.name from meta_ads.center_accounts a join org.centers c on c.id = a.center_id where a.store_id = ${storeId} order by c.name`)).map(r => r.name);
  const { offline_key_cipher: _k, ...shown } = store as Row & { offline_key_cipher?: unknown };
  void _k;
  return { ready: true as const, store: shown, counts, centers, minimum: lookalikeMinimum };
});

/** The customer list as a CSV for Ads Manager: header `phone`, then one hash per line, sorted, no repeats. */
export const metaAudienceCsv = (user: SignedInUser, centerId: string) => guard(async () => {
  const scope = await scopeFor(user);
  needAdmin(scope);
  needCenter(scope, centerId);
  const storeId = await storeOf(centerId);
  if (!storeId) throw new AppError("This center isn't linked to an ad account.", 409);
  const [store] = await rows<{ who: string }>(sql`select audience_who who from meta_ads.meta_ad_stores where store_id = ${storeId}`);
  const list = await rows<{ phone_hash: string }>(sql`select phone_hash from (${audiencePeople(storeId, store?.who ?? "ALL")}) x order by phone_hash`);
  await audit(storeId, user.id, "audience_download", { people: list.length });
  return "phone\n" + list.map(r => r.phone_hash).join("\n") + (list.length ? "\n" : "");
});

/** Set-up (administrators): the center's ad account, and every ad account to choose from when sharing one. */
export const metaSettings = (user: SignedInUser, centerId: string) => guard(async () => {
  const scope = await scopeFor(user);
  needAdmin(scope);
  needCenter(scope, centerId);
  const storeId = await storeOf(centerId);
  const [store] = storeId ? await rows(sql`select ${storeColumns} from meta_ads.meta_ad_stores s where s.store_id = ${storeId}`) : [];
  const accounts = await rows(sql`
    select s.store_id id, s.name, s.ad_account_id, (select coalesce(jsonb_agg(c.name order by c.name), '[]') from meta_ads.center_accounts a join org.centers c on c.id = a.center_id where a.store_id = s.store_id) centers
    from meta_ads.meta_ad_stores s order by s.name`);
  return { store: store ?? null, accounts, secretReady: (process.env.META_ADS_SECRET ?? "").length >= 32, standIn: standIn() };
});

/* ---------------------------------------------------------------- changing (administrators) */

export type MetaChange =
  | { action: "link"; centerId: string; storeId?: string; name?: string }
  | { action: "unlink"; centerId: string }
  | { action: "connection"; centerId: string; name: string; ad_account_id: string; offline_dataset_id: string; key?: string }
  | { action: "forget_key"; centerId: string }
  | { action: "send"; centerId: string; on: boolean }
  | { action: "audience"; centerId: string; on: boolean; who: "ALL" | "ADS"; name: string }
  | { action: "audience_update"; centerId: string }
  | { action: "check"; centerId: string }
  | { action: "test"; centerId: string; code: string }
  | { action: "send_again"; centerId: string; id: string };

const digits = (value: string) => value.replace(/\D/g, "");

/** Applies one change. Answers what the screen shows next; `kick` asks the route to give the sender a turn afterwards. */
export const metaChange = (user: SignedInUser, change: MetaChange) => guard(async (): Promise<{ result?: unknown; kick?: boolean }> => {
  const scope = await scopeFor(user);
  needAdmin(scope);
  const centerId = needCenter(scope, change.centerId);
  const me = user.id;

  if (change.action === "link") {
    const storeId = change.storeId ? await needStore(change.storeId) : crypto.randomUUID();
    if (!change.storeId) {
      const [center] = await rows<{ name: string }>(sql`select c.name from org.centers c where c.id = ${centerId}`);
      const name = (change.name?.trim() || `${center?.name ?? "Center"} ad account`).slice(0, 80);
      await run(sql`insert into meta_ads.meta_ad_stores (store_id, name, audience_name, updated_by) values (${storeId}, ${name}, ${`${center?.name ?? "AREX"} customers`.slice(0, 80)}, ${String(me)})`);
      await audit(storeId, me, "account_created", { name });
    }
    await run(sql`insert into meta_ads.center_accounts (center_id, store_id, linked_by) values (${centerId}, ${storeId}, ${me})
      on conflict (center_id) do update set store_id = excluded.store_id, linked_by = excluded.linked_by, linked_at = now()`);
    await audit(storeId, me, "center_linked", { centerId });
    return {};
  }
  const storeId = await storeOf(centerId);
  if (!storeId) throw new AppError("Link this center to an ad account first.", 409);

  switch (change.action) {
    case "unlink":
      await run(sql`delete from meta_ads.center_accounts where center_id = ${centerId}`);
      await audit(storeId, me, "center_unlinked", { centerId });
      return {};
    case "connection": {
      const account = digits(change.ad_account_id), dataset = digits(change.offline_dataset_id);
      const name = change.name.trim();
      const problems: Record<string, string> = {};
      if (!name) problems.name = "Give the ad account a name.";
      if (account.length < 6 || account.length > 20) problems.ad_account_id = "Enter the ad account ID, like act_1234567890.";
      if (dataset.length < 6 || dataset.length > 20) problems.offline_dataset_id = "Enter the dataset ID from Events Manager.";
      const key = change.key?.trim() ?? "";
      if (key && (key.length < 20 || key.length > 1000 || /\s/.test(key))) problems.key = "That doesn't look like a Meta key. Copy it again from Business settings.";
      const [field] = Object.keys(problems);
      if (field) throw Object.assign(new AppError(problems[field], 400), { field });
      const [before] = await rows<{ account: string | null }>(sql`select ad_account_id account from meta_ads.meta_ad_stores where store_id = ${storeId}`);
      const moved = before?.account && before.account !== "act_" + account;
      await run(sql`update meta_ads.meta_ad_stores set name = ${name.slice(0, 80)}, ad_account_id = ${"act_" + account}, offline_dataset_id = ${dataset},
        ${key ? sql`offline_key_cipher = ${encrypt(key)}, offline_key_saved_at = now(),` : sql``}
        ${moved ? sql`audience_id = null, lookalike_id = null, audience_synced_at = null, audience_count = 0, audience_added = 0, audience_removed = 0, audience_note = null, audience_failed = false, lookalike_tried_at = null, lookalike_note = null,` : sql``}
        updated_by = ${String(me)}, updated_at = now() where store_id = ${storeId}`);
      // The customer list and Lookalike belong to the old ad account, so they are forgotten with it.
      if (moved) { await run(sql`delete from meta_ads.meta_ad_audience_members where store_id = ${storeId}`); await run(sql`delete from meta_ads.meta_ad_insights where store_id = ${storeId}`); }
      await audit(storeId, me, "settings_saved", { adAccount: "act_" + account, dataset, accountChanged: Boolean(moved) });
      if (key) await audit(storeId, me, "key_saved");
      return { kick: true };
    }
    case "forget_key":
      await run(sql`update meta_ads.meta_ad_stores set offline_key_cipher = null, offline_key_saved_at = null, send_enabled = false, audience_enabled = false,
        updated_by = ${String(me)}, updated_at = now() where store_id = ${storeId}`);
      await audit(storeId, me, "key_forgotten");
      return {};
    case "send": {
      const [s] = await rows<{ ready: boolean }>(sql`select (ad_account_id is not null and offline_dataset_id is not null and offline_key_cipher is not null) ready from meta_ads.meta_ad_stores where store_id = ${storeId}`);
      if (change.on && !s?.ready) throw new AppError("Save the ad account, dataset and key first.", 409);
      // Switching on starts a new window: sales made while it was off are never sent later.
      await run(sql`update meta_ads.meta_ad_stores set send_enabled = ${change.on}, enabled_at = case when ${change.on} then now() else enabled_at end,
        updated_by = ${String(me)}, updated_at = now() where store_id = ${storeId}`);
      await audit(storeId, me, change.on ? "sending_on" : "sending_off");
      return { kick: change.on };
    }
    case "audience": {
      const name = change.name.trim();
      if (!name || name.length > 80) throw new AppError("Give the list a name of up to 80 characters.");
      const [s] = await rows<{ ready: boolean }>(sql`select (ad_account_id is not null and offline_key_cipher is not null) ready from meta_ads.meta_ad_stores where store_id = ${storeId}`);
      if (change.on && !s?.ready) throw new AppError("Save the ad account and key first.", 409);
      await run(sql`update meta_ads.meta_ad_stores set audience_enabled = ${change.on}, audience_who = ${change.who}, audience_name = ${name},
        updated_by = ${String(me)}, updated_at = now() where store_id = ${storeId}`);
      await audit(storeId, me, "audience_settings", { on: change.on, who: change.who });
      return {};
    }
    case "audience_update":
      await audit(storeId, me, "audience_update_now");
      return { result: await updateAudience(storeId, true) };
    case "check":
      return { result: await checkConnection(storeId) };
    case "test": {
      const code = change.code.trim();
      if (!/^[A-Za-z0-9]{4,20}$/.test(code)) throw new AppError("Copy the test code from Events Manager → Test events.");
      const { token, store } = await connectionOf(storeId);
      if (!store.dataset) throw new AppError("Save the dataset ID first.", 409);
      const answer = await graph(token, "POST", `${store.dataset}/events`, { data: [testEvent()], test_event_code: code });
      await audit(storeId, me, "test_event", { ok: !answer.error });
      if (answer.error) throw new AppError(`Meta refused the test event: ${words(answer)}`, 502);
      return { result: { ok: true } };
    }
    case "send_again": {
      const [r] = await rows<{ id: string }>(sql`
        update meta_ads.meta_ad_results r set status = 'waiting', attempts = 0, note = null, claimed_at = null
        where r.id = ${change.id} and r.center_id = ${centerId} and r.status in ('refused', 'held', 'unconfirmed') and not ${optedOut}
        returning r.id`);
      if (!r) throw new AppError("This result can't be sent again (it was sent, or the person asked to be kept out of Meta Ads).", 409);
      await audit(storeId, me, "send_again", { result: change.id });
      return { kick: true };
    }
  }
});

async function connectionOf(storeId: string) {
  const [store] = await rows<{ account: string | null; dataset: string | null; cipher: string | null }>(sql`select ad_account_id account, offline_dataset_id dataset, offline_key_cipher cipher from meta_ads.meta_ad_stores where store_id = ${storeId}`);
  if (!store?.cipher) throw new AppError("Save the key first.", 409);
  let token: string;
  try { token = decryptMetaKey(store.cipher); } catch (e) { if (e instanceof AppError) throw e; throw new AppError("The saved key can't be read (META_ADS_SECRET changed?). Save the key again.", 409); }
  return { token, store };
}

/** Check Connection: each line asked on its own, so one refusal shows on its line and the rest still run. */
async function checkConnection(storeId: string) {
  const { token, store } = await connectionOf(storeId);
  type Line = { label: string; state: "ok" | "bad" | "unknown"; text: string };
  const lines: Line[] = [];
  const me = await graph<{ id?: string; name?: string }>(token, "GET", "me", undefined, { fields: "id,name" });
  lines.push(me.error ? { label: "The key belongs to", state: "bad", text: words(me) } : { label: "The key belongs to", state: "ok", text: `${me.body?.name ?? "?"} (${me.body?.id ?? "?"})` });
  const perms = await graph<{ data?: Array<{ permission: string; status: string }> }>(token, "GET", "me/permissions");
  if (perms.error) lines.push({ label: "Key permissions", state: "unknown", text: words(perms) });
  else {
    const granted = new Set((perms.body?.data ?? []).filter(p => p.status === "granted").map(p => p.permission));
    const missing = ["ads_management", "ads_read", "business_management"].filter(p => !granted.has(p));
    lines.push({ label: "Key permissions", state: missing.length ? "bad" : "ok", text: missing.length ? `Missing ${missing.join(", ")}: make a new key with ${missing.length === 1 ? "it" : "them"} ticked.` : "ads_management, ads_read and business_management granted" });
  }
  let datasetOwner: { id?: string; name?: string } | undefined;
  if (store.dataset) {
    const ds = await graph<{ owner_business?: { id?: string; name?: string } }>(token, "GET", store.dataset, undefined, { fields: "owner_business{id,name}" });
    datasetOwner = ds.body?.owner_business;
    lines.push(ds.error ? { label: "Dataset owner", state: "bad", text: words(ds) } : { label: "Dataset owner", state: datasetOwner ? "ok" : "unknown", text: datasetOwner?.name ?? "Meta didn't say" });
  }
  if (store.account) {
    const acc = await graph<{ business?: { id?: string; name?: string } }>(token, "GET", store.account, undefined, { fields: "business{id,name},name" });
    const same = datasetOwner?.id && acc.body?.business?.id === datasetOwner.id;
    lines.push(acc.error ? { label: "Ad account owner", state: "bad", text: words(acc) }
      : { label: "Ad account owner", state: !datasetOwner ? "unknown" : same ? "ok" : "bad", text: `${acc.body?.business?.name ?? "No business"}${datasetOwner && !same ? ": not the dataset's owner, so the robot may not be allowed to send." : ""}` });
  }
  if (store.dataset && datasetOwner?.id && me.body?.id) {
    const users = await graph<{ data?: Array<{ id: string; tasks?: string[] }> }>(token, "GET", `${store.dataset}/assigned_users`, undefined, { business: datasetOwner.id, fields: "id,tasks" });
    const mine = users.body?.data?.find(u => u.id === me.body?.id);
    const ok = mine?.tasks?.some(t => ["UPLOAD", "EDIT", "MANAGE"].includes(t));
    lines.push(users.error ? { label: "Robot's rights on the dataset", state: "unknown", text: words(users) }
      : { label: "Robot's rights on the dataset", state: ok ? "ok" : "bad", text: ok ? mine!.tasks!.join(", ") : "Not assigned: Business settings → Data sources → Datasets → this dataset → Assign people → the system user → Full control." });
  } else lines.push({ label: "Robot's rights on the dataset", state: "unknown", text: "Needs the lines above first." });
  return { lines };
}

/* ---------------------------------------------------------------- the sender */

let running: Promise<void> | null = null;
let goAgain = false;

/** Gives the sender a turn: one run per server at a time; a second call asks it to go round again (3 passes, ~15 s). */
export function kickSender() {
  if (running) { goAgain = true; return running; }
  running = (async () => {
    const until = Date.now() + 15_000;
    for (let pass = 0; pass < 3; pass++) {
      goAgain = false;
      try { await guard(senderPass); } catch { console.error("Meta sender pass failed"); }
      if (!goAgain || Date.now() > until) break;
    }
  })().finally(() => { running = null; });
  return running;
}

async function senderPass() {
  // 1. Claims older than 5 minutes: Meta may already have them, so they are never sent again automatically.
  await run(sql`update meta_ads.meta_ad_results set status = 'unconfirmed', claimed_at = null, note = 'Sending took too long, so Meta may already have it. It was not sent again.'
    where status = 'waiting' and claimed_at < now() - interval '5 minutes'`);
  // 2. New advert sales since sending was switched on (and at most 7 days old), one row each, never two.
  await run(sql`
    insert into meta_ads.meta_ad_results (id, order_id, order_no, store_id, center_id, stage, source_key, value_minor, currency, occurred_at, phone_hash, country_hash, status, note)
    select gen_random_uuid(), p.id, 'ENQ' || lpad(e.no::text, 4, '0'), s.store_id, p.center_id,
      case when exists (select 1 from sales.purchases q where q.customer_id = p.customer_id and (q.bought_at, q.id) < (p.bought_at, p.id)) then 'repeat_order' else 'first_order' end,
      'order:' || p.id, p.value * 100, 'INR', p.bought_at, enquiries.enq_phone_hash(c.phone),
      case when c.phone ~ '^\\d{10}$' then encode(sha256(convert_to('in', 'UTF8')), 'hex') end,
      case when out.yes then 'refused' else 'waiting' end,
      case when out.yes then 'Not sent: this person asked to be kept out of Meta Ads.' end
    from sales.purchases p
    join enquiries.enquiries e on e.id = p.enquiry_id and e.source = 'AD'
    join sales.customers c on c.id = p.customer_id
    join meta_ads.center_accounts a on a.center_id = p.center_id
    join meta_ads.meta_ad_stores s on s.store_id = a.store_id and s.send_enabled and s.enabled_at is not null
    cross join lateral (select exists (select 1 from enquiries.meta_ad_opt_outs o where o.phone_key = c.phone) or e.meta_out yes) out
    where p.source = 'ENQUIRY' and p.created_at >= s.enabled_at and p.bought_at >= now() - make_interval(days => ${maxEventAgeDays})
      and enquiries.enq_phone_hash(c.phone) is not null
    on conflict (source_key) do nothing`);
  // 3. Up to 50 waiting results, each claimed in the database first so two servers never send the same one.
  const claimed = await rows<ResultForEvent & { store_id: string; attempts: number }>(sql`
    update meta_ads.meta_ad_results r set claimed_at = now()
    where r.id in (select id from meta_ads.meta_ad_results where status = 'waiting' and claimed_at is null order by created_at limit 50 for update skip locked)
    returning r.id, r.stage, r.value_minor, r.currency, r.occurred_at, r.phone_hash, r.country_hash, r.store_id, r.attempts`);
  const stores = new Map<string, { token?: string; dataset?: string; held?: string }>();
  for (const result of claimed) {
    if (!stores.has(result.store_id)) {
      const [s] = await rows<{ send: boolean; dataset: string | null; cipher: string | null; account: string | null }>(sql`select send_enabled send, offline_dataset_id dataset, offline_key_cipher cipher, ad_account_id account from meta_ads.meta_ad_stores where store_id = ${result.store_id}`);
      let entry: { token?: string; dataset?: string; held?: string };
      if (!s?.account || !s.dataset || !s.cipher) entry = { held: "On hold: the ad account set-up isn't finished." };
      else if (!s.send) entry = { held: "On hold: sending to Meta is switched off." };
      else { try { entry = { token: decryptMetaKey(s.cipher), dataset: s.dataset }; } catch { entry = { held: "On hold: the saved key can't be read. Save it again in set-up." }; } }
      stores.set(result.store_id, entry);
    }
    const store = stores.get(result.store_id)!;
    if (store.held) {
      await run(sql`update meta_ads.meta_ad_results set status = 'held', note = ${store.held}, claimed_at = null where id = ${result.id}`);
      continue;
    }
    const answer = await graph(store.token!, "POST", `${store.dataset}/events`, { data: [purchaseEvent(result)] });
    const outcome = outcomeOf(answer, Number(result.attempts));
    await run(sql`update meta_ads.meta_ad_results set status = ${outcome.status}, note = ${outcome.note ?? null}, claimed_at = null,
      attempts = attempts + ${outcome.countTry ? 1 : 0}, sent_at = case when ${outcome.status} = 'sent' then now() else sent_at end where id = ${result.id}`);
  }
  await run(sql`update meta_ads.meta_ad_stores set sender_ran_at = now()`);
  // 4. Customer audiences that are due, and Lookalikes still to be made.
  const due = await rows<{ store_id: string }>(sql`
    select store_id from meta_ads.meta_ad_stores where audience_enabled and ad_account_id is not null and offline_key_cipher is not null and (
      audience_attempted_at is null or (not audience_failed and audience_synced_at < now() - interval '20 hours') or (audience_failed and audience_attempted_at < now() - interval '1 hour')
      or (audience_id is not null and lookalike_id is null and audience_count >= ${lookalikeMinimum} and (lookalike_tried_at is null or lookalike_tried_at < now() - interval '30 minutes')))`);
  for (const s of due) await updateAudience(s.store_id, false).catch(() => console.error("Meta audience update failed"));
}

/** Brings one ad account's customer audience in step (only the differences), then tries the Lookalike when due. */
async function updateAudience(storeId: string, now: boolean) {
  const [store] = await rows<{ account: string; cipher: string; audience_id: string | null; lookalike_id: string | null; who: string; name: string; synced_at: string | null; enabled: boolean }>(sql`
    update meta_ads.meta_ad_stores set audience_claimed_at = now()
    where store_id = ${storeId} and (audience_claimed_at is null or audience_claimed_at < now() - interval '10 minutes')
    returning ad_account_id account, offline_key_cipher cipher, audience_id, lookalike_id, audience_who who, audience_name name, audience_synced_at synced_at, audience_enabled enabled`);
  if (!store) return { busy: true }; // the nightly run or another Update Now has it
  try {
    if (!store.enabled) throw new AppError("Switch the customer audience on first.", 409);
    if (!store.account || !store.cipher) throw new AppError("Save the ad account and key first.", 409);
    const token = decryptMetaKey(store.cipher);
    const dueList = now || !store.synced_at || Date.now() - new Date(store.synced_at).getTime() > 20 * 3_600_000;
    let audienceId = store.audience_id;
    const madeNow = !audienceId;
    if (dueList) {
      if (!audienceId) {
        const made = await graph<{ id?: string }>(token, "POST", `${store.account}/customaudiences`, { name: store.name, subtype: "CUSTOM", customer_file_source: "USER_PROVIDED_ONLY", description: "Customers, from AREX" });
        if (made.error || !made.body?.id) throw new Error(words(made));
        audienceId = made.body.id;
        await run(sql`update meta_ads.meta_ad_stores set audience_id = ${audienceId} where store_id = ${storeId}`);
      }
      const [diff] = await rows<{ add: string[]; remove: string[] }>(sql`
        with want as materialized (${audiencePeople(storeId, store.who)}),
        have as materialized (select phone_hash from meta_ads.meta_ad_audience_members where store_id = ${storeId} and list = 'customers')
        select coalesce((select jsonb_agg(w.phone_hash) from want w where not exists (select 1 from have h where h.phone_hash = w.phone_hash)), '[]') add,
          coalesce((select jsonb_agg(h.phone_hash) from have h where not exists (select 1 from want w where w.phone_hash = h.phone_hash)), '[]') remove`);
      for (let i = 0; i < diff.remove.length; i += 5000) {
        const part = diff.remove.slice(i, i + 5000);
        const a = await graph(token, "DELETE", `${audienceId}/users`, { payload: { schema: "PHONE_SHA256", data: part } });
        if (a.error) throw new Error(words(a));
        await run(sql`delete from meta_ads.meta_ad_audience_members where store_id = ${storeId} and list = 'customers' and phone_hash in ${part}`);
      }
      for (let i = 0; i < diff.add.length; i += 5000) {
        const part = diff.add.slice(i, i + 5000);
        const a = await graph(token, "POST", `${audienceId}/users`, { payload: { schema: "PHONE_SHA256", data: part } });
        if (a.error) throw new Error(words(a));
        await run(sql`insert into meta_ads.meta_ad_audience_members (store_id, list, phone_hash) select ${storeId}, 'customers', x from jsonb_array_elements_text(${JSON.stringify(part)}::jsonb) x on conflict do nothing`);
      }
      await run(sql`update meta_ads.meta_ad_stores set audience_synced_at = now(), audience_attempted_at = now(), audience_failed = false, audience_note = null,
        audience_added = ${diff.add.length}, audience_removed = ${diff.remove.length},
        audience_count = (select count(*)::int from meta_ads.meta_ad_audience_members where store_id = ${storeId} and list = 'customers') where store_id = ${storeId}`);
    }
    // Meta refuses a Lookalike from a list it is still processing, so never in the run that made the list.
    const [s] = await rows<{ count: number; lookalike: string | null; tried: string | null }>(sql`select audience_count count, lookalike_id lookalike, lookalike_tried_at tried from meta_ads.meta_ad_stores where store_id = ${storeId}`);
    if (!madeNow && audienceId && !s.lookalike && s.count >= lookalikeMinimum && (!s.tried || Date.now() - new Date(s.tried).getTime() > 30 * 60_000)) {
      const made = await graph<{ id?: string }>(token, "POST", `${store.account}/customaudiences`, {
        name: `${store.name} · Lookalike 1%`.slice(0, 80), subtype: "LOOKALIKE", origin_audience_id: audienceId, lookalike_spec: JSON.stringify(lookalikeSpec()),
      });
      if (made.body?.id && !made.error) await run(sql`update meta_ads.meta_ad_stores set lookalike_id = ${made.body.id}, lookalike_tried_at = now(), lookalike_note = null where store_id = ${storeId}`);
      else {
        const status = await graph<{ operation_status?: { description?: string } }>(token, "GET", audienceId, undefined, { fields: "operation_status" });
        const note = `${words(made)}${status.body?.operation_status?.description ? ` (list: ${status.body.operation_status.description})` : ""}`.slice(0, 300);
        await run(sql`update meta_ads.meta_ad_stores set lookalike_tried_at = now(), lookalike_note = ${note} where store_id = ${storeId}`);
      }
    }
    return { ok: true };
  } catch (e) {
    const note = (e instanceof Error ? e.message : "Couldn't reach Meta.").slice(0, 300);
    await run(sql`update meta_ads.meta_ad_stores set audience_attempted_at = now(), audience_failed = true, audience_note = ${note} where store_id = ${storeId}`);
    if (now) throw new AppError(`The customer audience didn't update: ${note}`, 502);
    return { ok: false };
  } finally {
    await run(sql`update meta_ads.meta_ad_stores set audience_claimed_at = null where store_id = ${storeId}`);
  }
}

/** For the daily job: one sender turn (which also updates audiences that are due). */
export async function metaDaily() {
  await kickSender();
  return { ok: true };
}

/** For audience lists (lib/meta-lists.ts): a center's ad account and key, only while "Send results to Meta" is on. Never leaves the server. */
export async function centerConnection(centerId: string) {
  const [store] = await rows<{ account: string | null; cipher: string | null }>(sql`
    select s.ad_account_id account, s.offline_key_cipher cipher from meta_ads.center_accounts a join meta_ads.meta_ad_stores s on s.store_id = a.store_id
    where a.center_id = ${centerId} and s.send_enabled`);
  if (!store?.account || !store.cipher) return null;
  return { account: store.account, token: decryptMetaKey(store.cipher) };
}
