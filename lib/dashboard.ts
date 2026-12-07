import { sql, type SQL } from "drizzle-orm";
import { getDb } from "@/db";
import { managersCenters } from "@/lib/enquiry-transfer";
import { staffId, timeWindows } from "@/lib/enquiries";
import { metaCenters } from "@/lib/meta-ads";
import { accessFor, viewCenterIds, viewOwners } from "@/lib/org";
import { AppError } from "@/lib/session";
import type { SignedInUser } from "@/lib/session";

/**
 * The home dashboard (design option A, "Today first"). Counts and first names only: no phone numbers, no money for
 * anyone but administrators, and no Meta keys. What a person is shown is worked out here from who they are, never from
 * what the browser sends:
 *   * an administrator: every enquiry, or those of the institution or center they chose after signing in;
 *   * a center manager: the centers they manage, and their own;
 *   * sales staff: their own enquiries.
 * The tiles at the top come from the shared 30 s pulse the app already makes, so they cost no extra request.
 */

type Row = Record<string, unknown>;
const rows = async <T = Row>(query: SQL) => (await getDb().execute(query)) as unknown as T[];

type Scope = { where: SQL; team: boolean; admin: boolean };

async function scopeFor(user: SignedInUser): Promise<Scope> {
  const me = staffId(user);
  if (user.role === "admin") {
    const [centers, owners] = await Promise.all([viewCenterIds(user), viewOwners(user)]);
    if (!centers) return { where: sql`true`, team: true, admin: true };
    const inCenters = centers.length ? sql`e.center_id in ${centers}` : sql`false`;
    const byOwner = owners?.length ? sql`(e.center_id is null and e.owner_id in ${owners})` : sql`false`;
    return { where: sql`(${inCenters} or ${byOwner})`, team: true, admin: true };
  }
  const managed = await managersCenters(user);
  if (managed.length) return { where: sql`(e.center_id in ${managed} or e.owner_id = ${me})`, team: true, admin: false };
  return { where: sql`e.owner_id = ${me}`, team: false, admin: false };
}

/** One enquiry to call next: the person's own, most urgent first (as the call queue orders them). */
export type NextCall = { id: string; no: number; name: string; categories: string[]; state: "over" | "due"; fresh: boolean; ask: boolean; back: boolean; created_at: string; due_at: string | null };
/** [staff id, due today, late]. */
export type TeamRow = [string, number, number];
/** [center id, to call today, overdue]: managers count the whole center, sales staff their own enquiries there. */
export type YourCenter = [string, number, number];
export type Today = { next: NextCall | null; team: TeamRow[] | null; centers: YourCenter[] | null };

/** The top of the dashboard: the next call and, for managers and administrators, the team. Reloaded when the pulse moves. */
export async function dashboardToday(user: SignedInUser): Promise<Today> {
  const scope = await scopeFor(user);
  const t = timeWindows();
  const me = staffId(user);
  const state = sql`enquiries.enq_call_state(e.status, e.dnc, e.ask_loss, e.stock_back_at, e.due_at, e.due_end, ${t.now}::timestamptz, ${t.today_end}::timestamptz, ${t.tomorrow_end}::timestamptz, ${t.week_end}::timestamptz)`;
  const [next] = await rows<NextCall>(sql`
    select * from (
      select e.id, e.no, e.name, to_jsonb(e.categories) categories, ${state} state, e.track = 'new' and e.first_contact_at is null fresh,
        e.ask_loss ask, e.stock_back_at is not null back, e.created_at, e.due_at
      from enquiries.enquiries e
      where e.owner_id = ${me} and e.status = 'OPEN' and not e.dnc
        and (e.ask_loss or e.stock_back_at is not null or e.due_at < ${t.today_end}::timestamptz)) d
    where state in ('over', 'due')
    order by state = 'over' desc, fresh desc, ask desc, due_at nulls first, id limit 1`);
  const team = scope.team ? (await rows<{ owner: string; due: number; late: number }>(sql`
    select e.owner_id owner,
      count(*) filter (where e.ask_loss or e.stock_back_at is not null or e.due_at < ${t.today_end}::timestamptz)::int due,
      count(*) filter (where e.due_end <= ${t.now}::timestamptz)::int late
    from enquiries.enquiries e where e.status = 'OPEN' and not e.dnc and ${scope.where}
    group by 1 order by late desc, due desc, owner limit 12`)).filter(r => r.due || r.late).map(r => [r.owner, r.due, r.late] as TeamRow) : null;
  // The driver may hand JSON back as text; the screen needs a list.
  if (next && !Array.isArray(next.categories)) next.categories = typeof next.categories === "string" ? JSON.parse(next.categories) : [];
  // Postgres's "2026-12-07 17:34:38+00" isn't read by Safari (iPhones): send standard ISO times.
  if (next) { next.created_at = new Date(next.created_at).toISOString(); next.due_at = next.due_at ? new Date(next.due_at).toISOString() : null; }
  return { next: next ?? null, team, centers: user.role === "admin" ? null : await yourCenters(user) };
}

/** Staff: each of their centers with what is due there (counts only). */
async function yourCenters(user: SignedInUser): Promise<YourCenter[]> {
  const access = await accessFor(user);
  if (!access.centers.size) return [];
  const t = timeWindows();
  const me = staffId(user);
  const ids = [...access.centers.keys()];
  const managed = ids.filter(id => access.centers.get(id) === "manager");
  const counted = await rows<{ c: string; due: number; late: number }>(sql`
    select e.center_id c,
      count(*) filter (where e.ask_loss or e.stock_back_at is not null or e.due_at < ${t.today_end}::timestamptz)::int due,
      count(*) filter (where e.due_end <= ${t.now}::timestamptz)::int late
    from enquiries.enquiries e
    where e.status = 'OPEN' and not e.dnc and e.center_id in ${ids}
      and (${managed.length ? sql`e.center_id in ${managed}` : sql`false`} or e.owner_id = ${me})
    group by 1`);
  return ids.map(id => { const r = counted.find(x => x.c === id); return [id, r?.due ?? 0, r?.late ?? 0]; });
}

/** [to call today, overdue, sold in 7 days, staff] for each center: Admin home's cards. */
export type CenterCard = [number, number, number, number];

/** Admin home (design option C): every center's numbers in two grouped queries. Administrators only; counts only. */
export async function centerCards(user: SignedInUser): Promise<Record<string, CenterCard>> {
  if (user.role !== "admin") throw new AppError("Only an administrator can do this.", 403);
  const t = timeWindows();
  const [counted, staff] = await Promise.all([
    rows<{ c: string; due: number; late: number; won: number }>(sql`
      select e.center_id c,
        count(*) filter (where e.status = 'OPEN' and not e.dnc and (e.ask_loss or e.stock_back_at is not null or e.due_at < ${t.today_end}::timestamptz))::int due,
        count(*) filter (where e.status = 'OPEN' and not e.dnc and e.due_end <= ${t.now}::timestamptz)::int late,
        count(*) filter (where e.status = 'WON' and e.won_at >= ${t.week}::timestamptz)::int won
      from enquiries.enquiries e
      where e.center_id is not null and (e.status = 'OPEN' or (e.status = 'WON' and e.won_at >= ${t.week}::timestamptz))
      group by 1`),
    rows<{ c: string; n: number }>(sql`
      select s.center_id c, count(*)::int n from org.staff_centers s join accounts.users u on u.id = s.user_id where u.active group by 1`),
  ]);
  const cards: Record<string, CenterCard> = {};
  const card = (id: string) => (cards[id] ??= [0, 0, 0, 0]);
  for (const r of counted) { const c = card(r.c); c[0] = r.due; c[1] = r.late; c[2] = r.won; }
  for (const r of staff) card(r.c)[3] = r.n;
  return cards;
}

/** The last 7 days: enquiry to sale, the sales value (administrators) and Meta's state (administrators and managers). */
export type Week = {
  steps: [number, number, number, number];
  value: number | null;
  meta: { centers: number; on: number; off: number; none: number; sent: number; attention: number } | null;
};

export async function dashboardWeek(user: SignedInUser): Promise<Week> {
  const scope = await scopeFor(user);
  const { week } = timeWindows();
  const [steps] = await rows<{ n: number; contacted: number; qualified: number; won: number; value: string | null }>(sql`
    select count(*)::int n, count(*) filter (where e.first_contact_at is not null)::int contacted,
      count(*) filter (where e.qualified_at is not null)::int qualified, count(*) filter (where e.status = 'WON')::int won,
      ${scope.admin ? sql`(select coalesce(sum(e.won_value), 0) from enquiries.enquiries e where e.status = 'WON' and e.won_at >= ${week}::timestamptz and ${scope.where})::text` : sql`null`} value
    from enquiries.enquiries e where e.created_at >= ${week}::timestamptz and e.status <> 'FALSE' and ${scope.where}`);
  return {
    steps: [steps?.n ?? 0, steps?.contacted ?? 0, steps?.qualified ?? 0, steps?.won ?? 0],
    value: scope.admin ? Number(steps?.value ?? 0) : null,
    meta: user.role === "admin" || scope.team ? await metaState(user).catch(() => null) : null,
  };
}

/** From the database only: never a call to Meta, so opening the dashboard costs nothing there. */
async function metaState(user: SignedInUser) {
  const centers = (await metaCenters(user)).centers.map(c => ({ id: String(c.id), state: String(c.state) }));
  if (!centers.length) return null;
  const ids = centers.map(c => c.id);
  const [r] = await rows<{ sent: number; attention: number }>(sql`
    select count(*) filter (where r.status = 'sent' and r.sent_at >= now() - interval '7 days')::int sent,
      count(*) filter (where r.status in ('refused', 'unconfirmed', 'held') and r.created_at >= now() - interval '30 days')::int attention
    from meta_ads.meta_ad_results r where r.center_id in ${ids}`);
  const count = (state: string) => centers.filter(c => c.state === state).length;
  return { centers: centers.length, on: count("on"), off: count("off"), none: count("none"), sent: r?.sent ?? 0, attention: r?.attention ?? 0 };
}
