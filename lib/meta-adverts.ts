import { sql } from "drizzle-orm";
import { getDb } from "@/db";
import { audit, decryptMetaKey, graph, guard, needAdmin, needCenter, rows, run, scopeFor, storeOf, words } from "@/lib/meta-ads";
import type { CampaignRow, Figures, Goal, OurRow } from "@/lib/meta-advice";
import { advertFigures, dayPlus, daySpans, periodDays, type InsightRow, type Period } from "@/lib/meta-rules";
import { AppError, type SignedInUser } from "@/lib/session";

/**
 * Meta Ads → By Advert (design option C, 12 Dec 2026; docs/plan-by-advert.md).
 *
 * Meta's figures are kept per advert per day, so any dates are added up here and Meta is asked only for days that are
 * missing or may have changed: today and yesterday after 15 minutes, the last 28 days once a day (Meta credits results
 * late), older days never again. The page gets one small tree; what is best and what to change is worked out from it in
 * the browser (lib/meta-advice.ts). Administrators see every center, managers only the centers they manage, sales
 * staff nothing. The Meta key never leaves the server.
 */

const settleDays = 28, spanDays = 30, workMs = 20_000;
type Store = {
  id: string; account: string | null; cipher: string | null; name: string; currency: string | null; timezone: string | null; items_age: number | null; account_age: number | null; failed_age: number | null; problem: string | null;
  tax_percent: string; tax_included: boolean; tax_from_invoice: boolean; invoice_tax_percent: string | null; invoice_date: string | null; margin_percent: string | null;
};
type Page<T> = { data?: T[]; paging?: { cursors?: { after?: string }; next?: string } };

/** Every page of a Meta list. Throws rather than answer with part of it. */
async function everything<T>(token: string, path: string, query: Record<string, string>, pages = 40) {
  const found: T[] = [];
  let after: string | undefined;
  for (let page = 0; page < pages; page++) {
    const answer = await graph<Page<T>>(token, "GET", path, undefined, { ...query, ...(after ? { after } : {}) });
    if (answer.error) throw Object.assign(new AppError(`Meta didn't give the advert figures: ${words(answer)}`, 502), { tooMuch: answer.error.code === 1 || answer.network === "dropped" || /reduce the amount/i.test(answer.error.message ?? "") });
    found.push(...(answer.body?.data ?? []));
    after = answer.body?.paging?.next ? answer.body.paging.cursors?.after : undefined;
    if (!after) return found;
  }
  throw new AppError("This ad account has more adverts than one reading can hold. Choose fewer days.", 502);
}

/** The account's currency and time zone, and the tax rate on its latest monthly invoice when it has invoices. */
async function readAccount(store: Store, token: string) {
  const answer = await graph<{ currency?: string; timezone_name?: string; business?: { id?: string } }>(token, "GET", store.account!, undefined, { fields: "currency,timezone_name,business{id}" });
  if (answer.error) throw new AppError(`Meta didn't give the advert figures: ${words(answer)}`, 502);
  const currency = /^[A-Z]{3}$/.test(answer.body?.currency ?? "") ? answer.body!.currency! : "INR", timezone = answer.body?.timezone_name || "Asia/Kolkata";
  // Only accounts on monthly invoicing have invoices (others get an error or an empty list): then the saved rate is used.
  type Invoice = { invoice_date?: string; billed_amount_details?: { net_amount?: string; tax_amount?: string } };
  const business = answer.body?.business?.id;
  const invoices = business && /^\w+$/.test(business) ? await graph<Page<Invoice>>(token, "GET", `${business}/business_invoices`, undefined, { fields: "invoice_date,billed_amount_details{net_amount,tax_amount}", limit: "12" }) : null;
  const rated = (invoices?.error ? [] : invoices?.body?.data ?? []).flatMap(i => {
    const net = Number(i.billed_amount_details?.net_amount), tax = Number(i.billed_amount_details?.tax_amount), date = /^\d{4}-\d{2}-\d{2}/.exec(i.invoice_date ?? "")?.[0];
    const percent = Math.round((tax / net) * 10_000) / 100;
    return date && net > 0 && percent >= 0 && percent <= 50 ? [{ date, percent }] : [];
  }).sort((a, b) => b.date.localeCompare(a.date))[0];
  await run(sql`update meta_ads.meta_ad_stores set currency = ${currency}, timezone = ${timezone}, account_read_at = now(),
    invoice_tax_percent = coalesce(${rated?.percent ?? null}::numeric, invoice_tax_percent), invoice_date = coalesce(${rated?.date ?? null}::date, invoice_date) where store_id = ${store.id} and ad_account_id = ${store.account}`);
  Object.assign(store, { currency, timezone }, rated ? { invoice_tax_percent: String(rated.percent), invoice_date: rated.date } : {});
}

/**
 * Locks the connection for a save, and says whether it is still the ad account that was read: an administrator may have
 * changed it meanwhile, and the old account's figures must not land under the new one. Two people reading at once save
 * one after the other (a shared lock would deadlock when both go on to stamp the row).
 */
const sameAccount = async (tx: Pick<ReturnType<typeof getDb>, "execute">, storeId: string, account: string) =>
  ((await tx.execute(sql`select 1 from meta_ads.meta_ad_stores where store_id = ${storeId} and ad_account_id = ${account} for no key update`)) as unknown as unknown[]).length > 0;

/** Names, status and where the budget is set, of every campaign, ad set and ad Meta still lists. */
async function readItems(storeId: string, account: string, token: string) {
  type Item = { id: string; name?: string; effective_status?: string; objective?: string; campaign_id?: string; adset_id?: string; daily_budget?: string; lifetime_budget?: string };
  const [campaigns, sets, ads] = await Promise.all([
    everything<Item>(token, `${account}/campaigns`, { fields: "id,name,effective_status,objective,daily_budget,lifetime_budget", limit: "200" }),
    everything<Item>(token, `${account}/adsets`, { fields: "id,name,effective_status,campaign_id,daily_budget,lifetime_budget", limit: "200" }),
    everything<Item>(token, `${account}/ads`, { fields: "id,name,effective_status,adset_id", limit: "200" }),
  ]);
  const shape = (kind: string, list: Item[], parent: (i: Item) => string | undefined) => list.map(i => ({
    id: i.id, kind, parent_id: parent(i) ?? null, name: (i.name ?? "").slice(0, 300), status: i.effective_status ?? "GONE", objective: i.objective ?? null,
    budget: Number(i.daily_budget) > 0 || Number(i.lifetime_budget) > 0,
  }));
  const items = [...shape("campaign", campaigns, () => undefined), ...shape("adset", sets, i => i.campaign_id), ...shape("ad", ads, i => i.adset_id)];
  await getDb().transaction(async tx => { if (await sameAccount(tx, storeId, account)) await tx.execute(sql`
    with listed as (select * from jsonb_to_recordset(${JSON.stringify(items)}::jsonb) x(id text, kind text, parent_id text, name text, status text, objective text, budget boolean)),
    gone as (update meta_ads.ad_items i set status = 'GONE' where i.store_id = ${storeId} and i.status <> 'GONE' and not exists (select 1 from listed l where l.id = i.id)),
    stamped as (update meta_ads.meta_ad_stores set items_read_at = now() where store_id = ${storeId})
    insert into meta_ads.ad_items as i (store_id, id, kind, parent_id, name, status, objective, budget)
    select ${storeId}, id, kind, parent_id, name, status, objective, budget from listed
    on conflict (store_id, id) do update set parent_id = excluded.parent_id, name = excluded.name, status = excluded.status, objective = excluded.objective, budget = excluded.budget
      where (i.parent_id, i.name, i.status, i.objective, i.budget) is distinct from (excluded.parent_id, excluded.name, excluded.status, excluded.objective, excluded.budget)`); });
}

// Without this filter Meta leaves out adverts deleted or archived since, and the spend would come up short.
const anyStatus = JSON.stringify([{ field: "ad.effective_status", operator: "IN", value: ["ACTIVE", "PAUSED", "DELETED", "PENDING_REVIEW", "DISAPPROVED", "PREAPPROVED", "PENDING_BILLING_INFO", "CAMPAIGN_PAUSED", "ARCHIVED", "ADSET_PAUSED", "IN_PROCESS", "WITH_ISSUES"] }]);

/**
 * Reads one stretch of days, one row per advert per day, and saves it whole. Too much or too slow for one answer: in
 * halves, newest first. Past the deadline nothing more is asked: the days stay unread and the page asks again.
 */
async function readDays(storeId: string, account: string, token: string, since: string, until: string, deadline: number, done: Set<string>): Promise<void> {
  if (Date.now() > deadline) return;
  let found: InsightRow[];
  try {
    found = await everything<InsightRow>(token, `${account}/insights`, {
      level: "ad", time_increment: "1", fields: "campaign_id,campaign_name,adset_id,adset_name,ad_id,ad_name,spend,impressions,inline_link_clicks,actions,action_values",
      time_range: JSON.stringify({ since, until }), filtering: anyStatus, limit: "500",
    });
  } catch (e) {
    if (!(e as { tooMuch?: boolean }).tooMuch || since === until || Date.now() > deadline) throw e;
    const half = dayPlus(since, Math.floor((Date.parse(until) - Date.parse(since)) / 86_400_000 / 2));
    await readDays(storeId, account, token, dayPlus(half, 1), until, deadline, done);
    return readDays(storeId, account, token, since, half, deadline, done);
  }
  const days = found.filter(r => r.ad_id && r.adset_id && r.campaign_id && r.date_start).map(r => {
    const f = advertFigures(r);
    return { day: r.date_start, ad_id: r.ad_id, adset_id: r.adset_id, campaign_id: r.campaign_id, spend: f.spend, impressions: f.impressions, clicks: f.clicks, chats: f.chats, leads: f.leads, purchases: f.purchases, value: f.value };
  });
  // Adverts Meta no longer lists still have a name here.
  const names = new Map<string, { id: string; kind: string; parent_id: string | null; name: string }>();
  for (const r of found) if (r.ad_id && r.adset_id && r.campaign_id) {
    names.set(r.campaign_id, { id: r.campaign_id, kind: "campaign", parent_id: null, name: (r.campaign_name ?? "").slice(0, 300) });
    names.set(r.adset_id, { id: r.adset_id, kind: "adset", parent_id: r.campaign_id, name: (r.adset_name ?? "").slice(0, 300) });
    names.set(r.ad_id, { id: r.ad_id, kind: "ad", parent_id: r.adset_id, name: (r.ad_name ?? "").slice(0, 300) });
  }
  const columns = sql.raw("day, ad_id, adset_id, campaign_id, spend, impressions, clicks, chats, leads, purchases, value");
  await getDb().transaction(async tx => {
    if (!await sameAccount(tx, storeId, account)) throw new AppError("The ad account was just changed. Refresh to read the new one.", 409);
    await tx.execute(sql`delete from meta_ads.ad_days where store_id = ${storeId} and day between ${since}::date and ${until}::date`);
    if (days.length) await tx.execute(sql`insert into meta_ads.ad_days (store_id, ${columns}) select ${storeId}, ${columns}
      from jsonb_to_recordset(${JSON.stringify(days)}::jsonb) x(day date, ad_id text, adset_id text, campaign_id text, spend numeric, impressions bigint, clicks int, chats int, leads int, purchases int, value numeric)
      on conflict (store_id, day, ad_id) do update set spend = excluded.spend, impressions = excluded.impressions, clicks = excluded.clicks, chats = excluded.chats, leads = excluded.leads, purchases = excluded.purchases, value = excluded.value`);
    if (names.size) await tx.execute(sql`insert into meta_ads.ad_items (store_id, id, kind, parent_id, name) select ${storeId}, id, kind, parent_id, name
      from jsonb_to_recordset(${JSON.stringify([...names.values()])}::jsonb) x(id text, kind text, parent_id text, name text) on conflict (store_id, id) do nothing`);
    await tx.execute(sql`insert into meta_ads.ad_days_read (store_id, day, read_at) select ${storeId}, d::date, now() from generate_series(${since}::date, ${until}::date, interval '1 day') d
      on conflict (store_id, day) do update set read_at = excluded.read_at`);
  });
  for (let day = since; day <= until; day = dayPlus(day, 1)) done.add(day);
}

/**
 * Keeps the campaign names staff choose from (lib/ad-source.ts) current even when nobody opens By Advert: the daily job
 * for every linked ad account, and after a list was asked for when its names are over 20 hours old. Never waited for.
 */
export async function refreshAdvertNames(centerId?: string) {
  const stale = await rows<{ id: string; account: string; cipher: string }>(sql`
    select s.store_id id, s.ad_account_id account, s.offline_key_cipher cipher from meta_ads.meta_ad_stores s
    where s.ad_account_id is not null and s.offline_key_cipher is not null and (s.items_read_at is null or s.items_read_at < now() - interval '20 hours')
      and (s.adverts_failed_at is null or s.adverts_failed_at < now() - interval '15 minutes')
      and exists (select 1 from meta_ads.center_accounts a join org.centers c on c.id = a.center_id where a.store_id = s.store_id and c.active and c.deleted_at is null ${centerId ? sql`and c.id = ${centerId}` : sql``})`);
  const result = { read: 0, failed: 0 }, deadline = Date.now() + workMs;
  for (const s of stale) {
    if (Date.now() > deadline) break;
    try { await readItems(s.id, s.account, decryptMetaKey(s.cipher)); result.read++; }
    catch (e) {
      result.failed++;
      await run(sql`update meta_ads.meta_ad_stores set adverts_failed_at = now(), adverts_problem = ${e instanceof AppError ? e.message : "Meta's campaigns couldn't be read."} where store_id = ${s.id} and ad_account_id = ${s.account}`);
    }
  }
  return result;
}

/** Days in the stretch that were never read or may have changed, newest first. */
const daysToRead = async (storeId: string, since: string, until: string, today: string, refresh: boolean) => (await rows<{ day: string; never: boolean }>(sql`
  select d::date::text "day", r.read_at is null "never" from generate_series(${since}::date, ${until}::date, interval '1 day') d
  left join meta_ads.ad_days_read r on r.store_id = ${storeId} and r.day = d::date
  where r.read_at is null or (r.read_at < d + make_interval(days => ${settleDays + 1}) and r.read_at < now() -
    case when d::date >= ${today}::date - 1 then make_interval(mins => ${refresh ? 1 : 15}) else interval '20 hours' end)
  order by d desc`));

/** Meta's own words may name the ad account or business: administrators see them whole, managers without the numbers. */
const forReader = (text: string, admin: boolean) => admin ? text : text.replace(/\b(act_)?\d{5,}\b/g, "[ID]");

export type AdvertAsk = { period: Period; since?: string; until?: string; refresh: boolean };

/** By Advert: the tree of campaigns, ad sets and ads with their figures for the dates and the period before. */
export const metaAdverts = (user: SignedInUser, centerId: string, ask: AdvertAsk) => guard(async () => {
  const scope = await scopeFor(user);
  needCenter(scope, centerId);
  const storeId = await storeOf(centerId);
  const [store] = storeId ? await rows<Store>(sql`
    select store_id id, ad_account_id account, offline_key_cipher cipher, name, currency, timezone, tax_percent, tax_included, tax_from_invoice, invoice_tax_percent, invoice_date::text invoice_date, margin_percent,
      extract(epoch from now() - items_read_at)::float8 items_age, extract(epoch from now() - account_read_at)::float8 account_age,
      extract(epoch from now() - adverts_failed_at)::float8 failed_age, adverts_problem problem
    from meta_ads.meta_ad_stores where store_id = ${storeId}`) : [];
  if (!storeId || !store?.account || !store.cipher) return { ready: false as const };
  const token = decryptMetaKey(store.cipher), account = store.account;

  // Meta not answering is not the end: what is already saved is shown, with a note.
  // After a refusal it isn't asked again for a minute, whoever opens the page (asking on makes Meta's limits worse).
  let problem = store.failed_age !== null && store.failed_age < 60 ? store.problem ?? "" : "";
  const attempt = async (work: () => Promise<unknown>) => {
    if (problem) return;
    try { await work(); } catch (e) {
      if (!(e instanceof AppError)) throw e;
      problem = e.message;
      if (e.status === 502) await run(sql`update meta_ads.meta_ad_stores set adverts_failed_at = now(), adverts_problem = ${problem} where store_id = ${storeId} and ad_account_id = ${account}`);
    }
  };
  if (store.account_age === null || store.account_age > 72_000) await attempt(() => readAccount(store, token));
  if (store.items_age === null || store.items_age > (ask.refresh ? 60 : 900)) await attempt(() => readItems(storeId, account, token));

  const zone = store.timezone ?? "Asia/Kolkata";
  const { since, until, today, before } = periodDays(ask.period, zone, ask.since, ask.until);
  // The dates and the ones before them touch, so one question finds every day to read; the dates themselves come first.
  const deadline = Date.now() + workMs, done = new Set<string>(), wanted = await daysToRead(storeId, before?.since ?? since, until, today, ask.refresh);
  for (const span of daySpans(wanted.map(d => d.day), spanDays)) await attempt(() => readDays(storeId, account, token, span.since, span.until, deadline, done));
  const never = wanted.filter(d => d.never && !done.has(d.day)), unread = never.filter(d => d.day >= since).length, beforeUnread = never.length - unread;
  if (problem && unread) {
    const [any] = await rows(sql`select 1 from meta_ads.ad_days_read where store_id = ${storeId} and day between ${since}::date and ${until}::date limit 1`);
    if (!any) throw new AppError(forReader(problem, scope.admin), 502);
  }

  const compare = before && !beforeUnread ? before : null;
  const now = sql`d.day between ${since}::date and ${until}::date`;
  const past = compare ? sql`d.day between ${compare.since}::date and ${compare.until}::date` : sql`false`;
  const columns = ["spend", "impressions", "clicks", "chats", "leads", "purchases", "value"];
  const sums = (when: typeof now) => sql`jsonb_build_array(${sql.join(columns.map(c => sql`coalesce(sum(d.${sql.raw(c)}) filter (where ${when}), 0)`), sql`, `)})`;
  // Our own enquiries and sales (docs/plan-real-roas.md), by the day the enquiry was added, in the ad account's days. A
  // manager's answer holds only the centers they manage.
  const mine = scope.admin ? sql`true` : sql`e.center_id in ${scope.centers}`;
  const added = sql`e.source = 'AD' and e.created_at >= (${since}::date)::timestamp at time zone ${zone} and e.created_at < (${until}::date + 1)::timestamp at time zone ${zone}`;
  const [figures, items, [read], others, ours, [unsure]] = await Promise.all([
    rows<{ ad_id: string; adset_id: string; campaign_id: string; now: Figures; before: Figures }>(sql`
      select d.ad_id, min(d.adset_id) adset_id, min(d.campaign_id) campaign_id, ${sums(now)} "now", ${sums(past)} "before"
      from meta_ads.ad_days d where d.store_id = ${storeId} and (${now} or ${past}) group by d.ad_id`),
    // What spent in the dates, what is running, and the names of campaigns Meta still lists.
    rows<{ id: string; kind: string; parent_id: string | null; name: string; status: string; objective: string | null; budget: boolean; goal: Goal | null }>(sql`
      with spent as (select distinct ad_id, adset_id, campaign_id from meta_ads.ad_days d where d.store_id = ${storeId} and ${now} and d.spend > 0)
      select id, kind, parent_id, name, status, objective, budget, goal from meta_ads.ad_items i where store_id = ${storeId}
        and (status = 'ACTIVE' or (kind = 'campaign' and status <> 'GONE') or id in (select ad_id from spent union select adset_id from spent union select campaign_id from spent))`),
    rows<{ at: string | null }>(sql`select min(read_at) at from meta_ads.ad_days_read where store_id = ${storeId} and day between ${since}::date and ${until}::date and day >= ${today}::date - 1`),
    // Which other centers share the ad account: names for administrators, only how many for managers (they may belong
    // to another institution).
    rows<{ id: string; name: string }>(sql`select c.id, c.name from meta_ads.center_accounts a join org.centers c on c.id = a.center_id where a.store_id = ${storeId} and a.center_id <> ${centerId} and c.deleted_at is null order by c.name`),
    rows<{ r: OurRow }>(sql`select jsonb_build_array(e.ad_campaign_id, e.ad_id, count(*), count(*) filter (where e.status = 'OPEN'), count(*) filter (where e.status = 'WON'), coalesce(sum(e.won_value) filter (where e.status = 'WON'), 0)) r
      from enquiries.enquiries e where e.ad_campaign_id in (select id from meta_ads.ad_items where store_id = ${storeId} and kind = 'campaign') and ${added} and ${mine} group by e.ad_campaign_id, e.ad_id`),
    rows<{ n: number }>(sql`select count(*)::int n from enquiries.enquiries e where e.ad_campaign_id is null and e.center_id in (select center_id from meta_ads.center_accounts where store_id = ${storeId}) and ${added} and ${mine}`),
  ]);

  const byAd = new Map(figures.map(f => [f.ad_id, f]));
  const campaigns = new Map<string, CampaignRow>(), sets = new Map<string, CampaignRow["sets"][number]>();
  for (const i of items) if (i.kind === "campaign") campaigns.set(i.id, { id: i.id, name: i.name, status: i.status, objective: i.objective, goal: i.goal, budget: i.budget, sets: [] });
  for (const i of items) if (i.kind === "adset") { const s = { id: i.id, name: i.name, status: i.status, budget: i.budget, ads: [] }; const c = campaigns.get(i.parent_id ?? ""); if (c) { c.sets.push(s); sets.set(i.id, s); } }
  for (const i of items) if (i.kind === "ad") {
    const f = byAd.get(i.id);
    sets.get(f?.adset_id ?? i.parent_id ?? "")?.ads.push({ id: i.id, name: i.name, status: i.status, now: f?.now ?? [0, 0, 0, 0, 0, 0, 0], before: compare && f ? f.before : null });
  }
  const fromInvoice = store.tax_from_invoice && store.invoice_tax_percent !== null;
  return {
    ready: true as const, admin: scope.admin, account: store.name, currency: store.currency ?? "INR", timezone: zone,
    shared: scope.admin ? others.map(o => o.name) : others.length ? [`${others.length} other ${others.length === 1 ? "center" : "centers"}`] : [],
    since, until, today, before: compare, unread, pending: unread + beforeUnread, problem: problem ? forReader(problem, scope.admin) : null, fetchedAt: read?.at ?? null,
    tax: { percent: Number(fromInvoice ? store.invoice_tax_percent : store.tax_percent), included: store.tax_included, invoice: fromInvoice ? store.invoice_date : null },
    campaigns: [...campaigns.values()],
    // rows: our enquiries and sales per campaign and ad. noRoas "shared": other centers spend from the same ad account
    // and this manager doesn't manage them, so spend and sales don't belong together. "currency": spend isn't in rupees, as sales are.
    ours: { rows: ours.map(o => o.r), unsure: unsure?.n ?? 0, noRoas: (store.currency ?? "INR") !== "INR" ? "currency" as const : scope.admin || others.every(o => scope.centers.includes(o.id)) ? null : "shared" as const, breakEven: store.margin_percent ? Math.round(10_000 / Number(store.margin_percent)) / 100 : null },
  };
});

/** Which result a campaign is judged on (administrators); null goes back to its objective in Meta. */
export const setAdvertGoal = (user: SignedInUser, input: { centerId: string; campaignId: string; goal: Goal | null }) => guard(async () => {
  const scope = await scopeFor(user);
  needAdmin(scope);
  const storeId = await storeOf(needCenter(scope, input.centerId));
  const [done] = storeId ? await rows(sql`update meta_ads.ad_items set goal = ${input.goal} where store_id = ${storeId} and id = ${input.campaignId} and kind = 'campaign' returning id`) : [];
  if (!storeId || !done) throw new AppError("This campaign isn't here any more.", 404);
  await audit(storeId, user.id, "advert_goal", { campaign: input.campaignId, goal: input.goal });
});

/** The tax rate for the spend breakdown and the profit margin behind the break-even ROAS, per ad account (administrators). */
export const setAdvertTax = (user: SignedInUser, input: { centerId: string; percent: number; included: boolean; fromInvoice: boolean; margin: number | null }) => guard(async () => {
  const scope = await scopeFor(user);
  needAdmin(scope);
  const storeId = await storeOf(needCenter(scope, input.centerId));
  if (!storeId) throw new AppError("Link this center to an ad account first.", 409);
  await run(sql`update meta_ads.meta_ad_stores set tax_percent = ${input.percent}, tax_included = ${input.included}, tax_from_invoice = ${input.fromInvoice}, margin_percent = ${input.margin}::numeric, updated_by = ${String(user.id)}, updated_at = now() where store_id = ${storeId}`);
  await audit(storeId, user.id, "advert_tax", { percent: input.percent, included: input.included, fromInvoice: input.fromInvoice, margin: input.margin });
});
