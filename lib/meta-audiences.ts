import { sql, type SQL } from "drizzle-orm";
import { getDb } from "@/db";
import { audit, guard, needAdmin, needCenter, scopeFor } from "@/lib/meta-ads";
import { custom, customCounts, customKeyValid, deleteInMeta, labelled, metaLabels, metaMinimumPeople, metaReady, syncOneList, type MetaLabel } from "@/lib/meta-lists";
import { AppError, type SignedInUser } from "@/lib/session";

/**
 * Meta Ads → Audience (design option A, 8 Dec 2026): a center's audiences in the label groups Ads Manager uses
 * (Customers, Engaged audiences, Lookalikes, Other). Administrators make and remove audiences; managers of the center
 * see them and switch them on or off. Sales staff never get here (scopeFor). No names or phone numbers come back:
 * only counts.
 */

type Row = Record<string, unknown>;
const rows = async <T = Row>(query: SQL) => (await getDb().execute(query)) as unknown as T[];
const storeIdOf = async (centerId: string) => (await rows<{ store_id: string }>(sql`select store_id from meta_ads.center_accounts where center_id = ${centerId}`))[0]?.store_id ?? null;

export const periods = [90, 180, 365, 730] as const;

/** The center's audiences, its categories and whether it has the value tiers High and Low value need. */
export const metaAudiences = (user: SignedInUser, centerId: string) => guard(async () => {
  const scope = await scopeFor(user);
  needCenter(scope, centerId);
  const [lists, categories, tiers, ready] = await Promise.all([
    rows(sql`
      select l.id, l.kind, l.label, l.scope, l.category_id "categoryId", k.name category, l.days, coalesce(l.name, c.name || ' · ' || coalesce(t.label, 'Buyers by value')) name,
        l.enabled, l.sent, l.synced_at "syncedAt", l.failed, l.note, l.lookalike, l.lookalike_id is not null "lookalikeMade", l.lookalike_note "lookalikeNote", to_jsonb(l.sources) sources
      from sales.meta_lists l join org.centers c on c.id = l.center_id
      left join org.categories k on k.id = l.category_id left join org.value_tiers t on t.id = l.tier_id
      where l.center_id = ${centerId} and not (l.kind in ('LABEL', 'CUSTOM') and l.scope = 'CATEGORY' and l.category_id is null) and not (l.kind = 'TIER' and l.tier_id is null)
      order by l.created_at`),
    rows(sql`select id, name from org.categories where center_id = ${centerId} and active order by position, name`),
    rows<{ id: string; label: string }>(sql`select id::text id, label from org.value_tiers where center_id = ${centerId} order by min_value desc`),
    metaReady(centerId),
  ]);
  return { admin: scope.admin, ready, lists, categories, tiers: tiers.length, tierList: tiers, minimum: metaMinimumPeople, periods };
});

type Draft = { centerId: string; label: MetaLabel; categoryId: string | null; days: number };

async function checkDraft(draft: Draft) {
  if (!(draft.label in metaLabels)) throw new AppError("Choose one of Meta's labels.", 400);
  if (!periods.includes(draft.days as typeof periods[number])) throw new AppError("Choose a period.", 400);
  let category: string | null = null;
  if (draft.categoryId) {
    const [row] = await rows<{ name: string }>(sql`select name from org.categories where id = ${draft.categoryId} and center_id = ${draft.centerId} and active`);
    if (!row) throw new AppError("This category isn't one of the center's any more. Reload and try again.", 409);
    category = row.name;
  }
  if (draft.label === "HIGH_VALUE_CUSTOMERS" || draft.label === "LOW_VALUE_CUSTOMERS") {
    const [t] = await rows<{ n: number }>(sql`select count(*)::int n from org.value_tiers where center_id = ${draft.centerId}`);
    if ((t?.n ?? 0) < 2) throw new AppError("High and Low value need at least two value tiers. Set them in the center's Value tiers first.", 409);
  }
  return category;
}

/** How many people an audience would hold now, while it is being made. Just a count. */
export const metaAudienceCount = (user: SignedInUser, draft: Draft) => guard(async () => {
  const scope = await scopeFor(user);
  needCenter(scope, draft.centerId);
  needAdmin(scope);
  const category = await checkDraft(draft);
  const [row] = await rows<{ n: number }>(sql`select count(*)::int n from (${labelled({ center_id: draft.centerId, label: draft.label, category_id: draft.categoryId, days: draft.days }, category)}) x`);
  return { count: row?.n ?? 0 };
});

/** Makes an audience (administrators) and, when switched on, sends it to Meta straight away. */
export const createMetaAudience = (user: SignedInUser, draft: Draft & { name: string; on: boolean; lookalike: boolean }) => guard(async () => {
  const scope = await scopeFor(user);
  needCenter(scope, draft.centerId);
  needAdmin(scope);
  await checkDraft(draft);
  const name = draft.name.trim().slice(0, 80);
  if (!name) throw new AppError("Give the audience a name.", 400);
  if (draft.on && !(await metaReady(draft.centerId))) throw new AppError("Switch on Send results to Meta in the center's Meta Ads settings first.", 409);
  const id = crypto.randomUUID();
  try {
    await getDb().execute(sql`insert into sales.meta_lists (id, center_id, kind, label, scope, category_id, days, name, enabled, lookalike)
      values (${id}, ${draft.centerId}, 'LABEL', ${draft.label}, ${draft.categoryId ? "CATEGORY" : "ALL"}, ${draft.categoryId}, ${draft.days}, ${name}, ${draft.on}, ${draft.lookalike})`);
  } catch (e) {
    const code = (e as { code?: string; cause?: { code?: string } })?.code ?? (e as { cause?: { code?: string } })?.cause?.code;
    if (code === "23505") throw new AppError("This center already has that audience (same label, category and period).", 409);
    throw e;
  }
  await audit(await storeIdOf(draft.centerId), user.id, "audience_create", { label: draft.label, category: draft.categoryId, days: draft.days, on: draft.on });
  if (draft.on) await syncOneList(id, draft.centerId);
  return { id };
});

type CustomDraft = { centerId: string; sources: string[]; categoryId: string | null; days: number };

/** Checks a custom audience being made: known ticks, one of the periods, the center's own category. Answers the category's name. */
async function checkCustom(draft: CustomDraft) {
  const sources = [...new Set(draft.sources)];
  if (sources.length > 40 || sources.some(k => !customKeyValid(k, draft.centerId))) throw new AppError("Choose from the listed options.", 400);
  if (sources.filter(k => k.startsWith("spend:")).length > 1) throw new AppError("Give one Spent at least amount.", 400);
  if (!periods.includes(draft.days as typeof periods[number])) throw new AppError("Choose a period.", 400);
  let category: string | null = null;
  if (draft.categoryId) {
    const [row] = await rows<{ name: string }>(sql`select name from org.categories where id = ${draft.categoryId} and center_id = ${draft.centerId} and active`);
    if (!row) throw new AppError("This category isn't one of the center's any more. Reload and try again.", 409);
    category = row.name;
  }
  return { sources, category };
}

/** While a custom audience is made: how many people each tick holds on its own, and the total for the ticked ones. Counts only. */
export const metaCustomCount = (user: SignedInUser, draft: CustomDraft) => guard(async () => {
  const scope = await scopeFor(user);
  needCenter(scope, draft.centerId);
  needAdmin(scope);
  const { sources, category } = await checkCustom(draft);
  const list = { center_id: draft.centerId, category_id: draft.categoryId, days: draft.days };
  const tiers = await rows<{ id: string }>(sql`select id::text id from org.value_tiers where center_id = ${draft.centerId}`);
  const [[each], [total]] = await Promise.all([
    rows<{ enquiry: Record<string, number> | null; customer: Record<string, number> | null }>(customCounts(list, category, tiers.map(t => t.id))),
    sources.length ? rows<{ n: number }>(sql`select count(*)::int n from (${custom({ ...list, sources }, category)}) x`) : Promise.resolve([{ n: 0 }]),
  ]);
  return { each: { ...each?.enquiry, ...each?.customer }, total: total?.n ?? 0 };
});

/** Makes a custom audience (administrators): with a Meta label to target, or none to exclude. Sent straight away when switched on. */
export const createCustomAudience = (user: SignedInUser, draft: CustomDraft & { name: string; on: boolean; label: MetaLabel | null }) => guard(async () => {
  const scope = await scopeFor(user);
  needCenter(scope, draft.centerId);
  needAdmin(scope);
  const { sources } = await checkCustom(draft);
  if (!sources.length) throw new AppError("Tick at least one option.", 400);
  if (draft.label && !(draft.label in metaLabels)) throw new AppError("Choose one of Meta's labels.", 400);
  const name = draft.name.trim().slice(0, 80);
  if (!name) throw new AppError("Give the audience a name.", 400);
  if (draft.on && !(await metaReady(draft.centerId))) throw new AppError("Switch on Send results to Meta in the center's Meta Ads settings first.", 409);
  const id = crypto.randomUUID();
  await getDb().execute(sql`insert into sales.meta_lists (id, center_id, kind, label, scope, category_id, days, name, enabled, sources)
    values (${id}, ${draft.centerId}, 'CUSTOM', ${draft.label}, ${draft.categoryId ? "CATEGORY" : "ALL"}, ${draft.categoryId}, ${draft.days}, ${name}, ${draft.on},
      (select array_agg(k) from jsonb_array_elements_text(${JSON.stringify(sources)}::jsonb) k))`);
  await audit(await storeIdOf(draft.centerId), user.id, "audience_create", { custom: sources.length, label: draft.label, category: draft.categoryId, days: draft.days, on: draft.on });
  if (draft.on) await syncOneList(id, draft.centerId);
  return { id };
});

async function listOf(id: string) {
  const [list] = await rows<{ center_id: string; kind: string; meta_id: string | null; lookalike_id: string | null }>(sql`select center_id, kind, meta_id, lookalike_id from sales.meta_lists where id = ${id}`);
  if (!list) throw new AppError("This audience isn't here any more. Reload and try again.", 404);
  return list;
}

/** Switches an audience on or off (administrators and the center's managers). Off empties it in Meta. */
export const switchMetaAudience = (user: SignedInUser, input: { id: string; on: boolean; lookalike?: boolean }) => guard(async () => {
  const scope = await scopeFor(user);
  const list = await listOf(input.id);
  needCenter(scope, list.center_id);
  if (list.kind !== "LABEL" && list.kind !== "CUSTOM") needAdmin(scope);
  if (list.kind === "CUSTOM" && input.lookalike) throw new AppError("Custom audiences are for excluding, so they don't get a Lookalike.", 400);
  if (input.on && !(await metaReady(list.center_id))) throw new AppError("Switch on Send results to Meta in the center's Meta Ads settings first.", 409);
  await getDb().execute(sql`update sales.meta_lists set enabled = ${input.on} ${input.lookalike === undefined ? sql`` : sql`, lookalike = ${input.lookalike}`} where id = ${input.id}`);
  await audit(await storeIdOf(list.center_id), user.id, "audience_switch", { id: input.id, on: input.on });
  await syncOneList(input.id, list.center_id);
  return {};
});

/** Removes an audience (administrators): deleted in Meta with its Lookalike, then here. */
export const deleteMetaAudience = (user: SignedInUser, id: string) => guard(async () => {
  const scope = await scopeFor(user);
  needAdmin(scope);
  const list = await listOf(id);
  needCenter(scope, list.center_id);
  if (list.kind !== "LABEL" && list.kind !== "CUSTOM") throw new AppError("Value-tier lists are changed in the center's Value tiers.", 409);
  try { await deleteInMeta(list.center_id, [list.lookalike_id, list.meta_id]); }
  catch (e) { throw new AppError(`Meta didn't delete it: ${e instanceof Error ? e.message : "try again"}`, 502); }
  await getDb().execute(sql`delete from sales.meta_lists where id = ${id}`);
  await audit(await storeIdOf(list.center_id), user.id, "audience_delete", { id });
  return {};
});

/** "Update now" for one center's audiences. */
export const syncMetaAudiences = (user: SignedInUser, centerId: string) => guard(async () => {
  const scope = await scopeFor(user);
  needCenter(scope, centerId);
  const lists = await rows<{ id: string }>(sql`select id from sales.meta_lists where center_id = ${centerId} and (enabled or sent > 0)`);
  for (const l of lists) await syncOneList(l.id, centerId);
  return { lists: lists.length };
});
