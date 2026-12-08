import { and, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { categories, centers, institutions, staffCenters, users, valueTiers } from "@/db/schema";
import { hashPassword } from "@/lib/passwords";
import { isTheme, type ThemeKey } from "@/lib/themes";
import { AppError, type SignedInUser } from "@/lib/session";
import { addDayOff, removeDayOff, saveCallHours, upcomingDaysOff } from "@/lib/days-off";
import type { CallWindow } from "@/lib/enquiry-schedule";

/**
 * Institutions, centers, staff and value tiers. Who may see and change what is decided here, from the signed-in person,
 * never from what the browser sends:
 *   * An administrator belongs to no institution: they see and change every institution, center and person.
 *   * A manager sees the centers they manage, sets those centers' value tiers, categories, call hours and days off, and
 *     adds, removes and resets sales staff there (not managers, not administrators, not themselves).
 *   * Sales staff see their institution's name, and their centers' names, logos, active categories, call hours and
 *     upcoming days off (who is away, by id: the queue moves calls with them). Nothing else.
 * Logo and categories belong to each center. Deleting a center or institution closes it and hides it; administrators
 * can restore it for 30 days (restoreDays), after which the daily job takes its staff off it for good.
 * Staff e-mails and phone numbers leave the server only for administrators and the managers of that center.
 */

export type CenterRole = "manager" | "sales";
const now = () => new Date().toISOString();
/** How long a deleted center or institution can be restored. */
export const restoreDays = 30;
const restoreFrom = () => new Date(Date.now() - restoreDays * 86_400_000).toISOString();
const newId = () => crypto.randomUUID();
type Row = Record<string, unknown>;

/** The person's institution and the centers they work at (only active centers of their own institution). */
export async function accessFor(user: SignedInUser) {
  const admin = user.role === "admin";
  const rows = user.institutionId && !admin
    ? await getDb().select({ centerId: staffCenters.centerId, role: staffCenters.role }).from(staffCenters)
      .innerJoin(centers, eq(centers.id, staffCenters.centerId))
      .where(and(eq(staffCenters.userId, user.id), eq(centers.institutionId, user.institutionId), eq(centers.active, true), isNull(centers.deletedAt)))
    : [];
  return { admin, institutionId: admin ? null : user.institutionId, centers: new Map(rows.map(r => [r.centerId, r.role as CenterRole])) };
}
export type Access = Awaited<ReturnType<typeof accessFor>>;

/* ---------------------------------------------------------------- an administrator's chosen view (design option C) */

/**
 * After each sign-in an administrator chooses one institution, one of its centers, or all institutions; every screen
 * then shows only that. It narrows what an administrator is shown and never widens what anyone may see: staff have no
 * view, their own centers decide.
 */
export const viewOf = (user: SignedInUser) => user.view?.chosen && user.view.institutionId ? { institutionId: user.view.institutionId, centerId: user.view.centerId } : null;

/** The centers in an administrator's view (null: no narrowing). */
export async function viewCenterIds(user: SignedInUser) {
  const view = viewOf(user);
  if (!view) return null;
  const rows = await getDb().select({ id: centers.id }).from(centers)
    .where(and(eq(centers.institutionId, view.institutionId), view.centerId ? eq(centers.id, view.centerId) : undefined));
  return rows.map(r => r.id);
}

/**
 * For enquiries registered before each enquiry had a center: whose of those an administrator's view shows (null:
 * everyone's). An institution shows its staff's, a center those of the staff who work there.
 */
export async function viewOwners(user: SignedInUser) {
  const view = viewOf(user);
  if (!view) return null;
  const db = getDb();
  const rows = view.centerId
    ? await db.select({ id: staffCenters.userId }).from(staffCenters).innerJoin(users, eq(users.id, staffCenters.userId))
      .where(and(eq(staffCenters.centerId, view.centerId), eq(users.institutionId, view.institutionId)))
    : await db.select({ id: users.id }).from(users).where(eq(users.institutionId, view.institutionId));
  return rows.map(r => String(r.id));
}

/**
 * The center a new enquiry is registered to. An administrator runs the ads for every institution and says which center
 * each enquiry is for (inside their chosen view; one chosen center is used without asking). Staff register to one of
 * their own centers; with only one, it is used without asking.
 */
export async function enquiryCenter(user: SignedInUser, asked: unknown) {
  const access = await accessFor(user);
  const wanted = typeof asked === "string" && asked ? asked : null;
  if (!access.admin) {
    if (wanted) { if (!access.centers.has(wanted)) throw new AppError("You can only register enquiries at a center you work at.", 403); return wanted; }
    const mine = [...access.centers.keys()];
    if (mine.length > 1) throw new AppError("Choose the center this enquiry is for.", 400);
    return mine[0] ?? null;
  }
  const inView = await viewCenterIds(user);
  const id = wanted ?? (inView?.length === 1 ? inView[0] : null);
  if (!id) {
    const [any] = await getDb().select({ id: centers.id }).from(centers).where(and(eq(centers.active, true), isNull(centers.deletedAt))).limit(1);
    if (any) throw new AppError("Choose the center this enquiry is for.", 400);
    return null;
  }
  const [center] = await getDb().select({ id: centers.id }).from(centers).where(and(eq(centers.id, id), eq(centers.active, true), isNull(centers.deletedAt))).limit(1);
  if (!center || (inView && !inView.includes(id))) throw new AppError("This center isn't open, or isn't in the institution you chose.", 400);
  return center.id;
}

/** Admin home and the switcher: every institution with its centers. Names only, administrators only. */
export async function viewChoices(user: SignedInUser) {
  if (user.role !== "admin") throw new AppError("Only an administrator can do this.", 403);
  const db = getDb();
  const list = await db.select({ id: institutions.id, name: institutions.name }).from(institutions)
    .where(isNull(institutions.deletedAt)).orderBy(institutions.name);
  const centerRows = await db.select({ id: centers.id, institutionId: centers.institutionId, name: centers.name, city: centers.city, active: centers.active, logoHash: centers.logoHash })
    .from(centers).where(isNull(centers.deletedAt)).orderBy(sql`${centers.active} desc`, centers.name);
  return list.map(i => ({ ...i, centers: centerRows.filter(c => c.institutionId === i.id).map(c => ({ id: c.id, name: c.name, city: c.city, active: c.active, logoHash: c.logoHash })) }));
}

/** Checks a choice before it is saved: an institution that exists, and a center of that institution. */
export async function checkView(user: SignedInUser, choice: { institutionId: string | null; centerId: string | null }) {
  if (user.role !== "admin") throw new AppError("Only an administrator can do this.", 403);
  if (!choice.institutionId) return { institutionId: null, centerId: null };
  const access = await accessFor(user);
  const institutionId = await needAdminOf(access, choice.institutionId);
  if (!choice.centerId) return { institutionId, centerId: null };
  if (await institutionOf(choice.centerId) !== institutionId) throw new AppError("This center isn't part of that institution.", 400);
  return { institutionId, centerId: choice.centerId };
}

/** An administrator, naming an institution that exists. */
async function needAdminOf(access: Access, institutionId: string | undefined) {
  if (!access.admin) throw new AppError("Only an administrator can do this.", 403);
  const [row] = institutionId ? await getDb().select({ id: institutions.id }).from(institutions).where(and(eq(institutions.id, institutionId), isNull(institutions.deletedAt))).limit(1) : [];
  if (!row) throw new AppError("This institution no longer exists. Reload and try again.", 404);
  return row.id;
}
/** A center this person may manage: administrators any center, managers the centers they manage. */
export async function needManagedCenter(access: Access, centerId: string) {
  const [center] = await getDb().select({ id: centers.id, institutionId: centers.institutionId }).from(centers).where(and(eq(centers.id, centerId), isNull(centers.deletedAt))).limit(1);
  if (!center || !(access.admin || (center.institutionId === access.institutionId && access.centers.get(centerId) === "manager"))) throw new AppError("This center isn't yours to manage.", 403);
  return center.id;
}
/** The institution a center belongs to. */
export async function institutionOf(centerId: string) {
  const [center] = await getDb().select({ institutionId: centers.institutionId }).from(centers).where(and(eq(centers.id, centerId), isNull(centers.deletedAt))).limit(1);
  if (!center) throw new AppError("This center no longer exists.", 404);
  return center.institutionId;
}

/* ---------------------------------------------------------------- reading */

/** Everything the setup page and the app frame need, cut to what this person may see. */
export async function orgOverview(user: SignedInUser) {
  const access = await accessFor(user);
  const db = getDb();
  const manages = [...access.centers.values()].includes("manager");
  const me = { admin: access.admin, manages };
  if (!access.admin && !access.institutionId) return { institution: null, institutions: [], categories: [], centers: [], me, deleted: null };
  const scope = access.admin ? undefined : access.institutionId!;
  // An administrator who chose one institution (or one of its centers) sees only that.
  const view = access.admin ? viewOf(user) : null;

  const institutionRows = await db.select({
    id: institutions.id, name: institutions.name, shortName: institutions.shortName,
    // Contact details are for administrators: they are the only ones who edit them.
    ...(access.admin ? { phone: institutions.phone, email: institutions.email, address: institutions.address, gstNo: institutions.gstNo } : {}),
  }).from(institutions).where(and(isNull(institutions.deletedAt), scope ? eq(institutions.id, scope) : view ? eq(institutions.id, view.institutionId) : undefined)).orderBy(institutions.name);
  // The menu shows an institution's name: a person's own, or the one an administrator chose (or their only one).
  const institution = institutionRows.length === 1 ? institutionRows[0] : null;

  const visible = access.admin ? null : [...access.centers.keys()];
  // Each center's categories: administrators every one (hidden ones too), staff the active ones of their own centers.
  const categoryRows = visible?.length === 0 ? [] : await db.select({ id: categories.id, centerId: categories.centerId, name: categories.name, active: categories.active })
    .from(categories).innerJoin(centers, eq(centers.id, categories.centerId))
    .where(and(isNull(centers.deletedAt), visible ? and(inArray(categories.centerId, visible), eq(categories.active, true)) : undefined,
      view ? eq(centers.institutionId, view.institutionId) : undefined, view?.centerId ? eq(centers.id, view.centerId) : undefined))
    .orderBy(categories.position, categories.name);

  let centerRows: Row[] = [];
  if (visible === null || visible.length) {
    const result = await db.execute(sql`
      select c.id, c.institution_id "institutionId", c.name, c.code, c.city, c.active, c.logo_hash "logoHash", c.theme, to_jsonb(c.call_days) "callDays", c.call_windows "callWindows",
        (select s.store_id from meta_ads.center_accounts s where s.center_id = c.id) "metaStore",
        (select count(*)::int from org.staff_centers s join accounts.users u on u.id = s.user_id where s.center_id = c.id and u.active) staff,
        (select count(*)::int from org.staff_centers s join accounts.users u on u.id = s.user_id where s.center_id = c.id and u.active and s.role = 'manager') managers,
        (select count(*)::int from org.value_tiers t where t.center_id = c.id) tiers
      from org.centers c
      where c.deleted_at is null and ${visible === null ? (view ? sql`c.institution_id = ${view.institutionId} ${view.centerId ? sql`and c.id = ${view.centerId}` : sql``}` : sql`true`) : sql`c.institution_id = ${access.institutionId} and c.id in ${visible} and c.active`}
      order by c.active desc, c.name`);
    centerRows = result as unknown as Row[];
  }
  // Sales staff see only each center's name and code; counts are for those who manage it.
  const shownCenters = centerRows.map(c => {
    const role = access.admin ? "admin" : access.centers.get(String(c.id));
    if (role === "sales") return { id: c.id, institutionId: c.institutionId, name: c.name, code: c.code, logoHash: c.logoHash, theme: c.theme, callDays: c.callDays, callWindows: c.callWindows, role };
    // Which ad account a center uses is for administrators.
    const shown: Row = { ...c, role };
    if (!access.admin) delete shown.metaStore;
    return shown;
  });
  // Closed days and absences still to come, so every screen schedules calls around them without asking again.
  // Why someone is away is for those who manage the center (and the person themself); others see only the days.
  const daysOff = (await upcomingDaysOff(shownCenters.map(c => String(c.id))))
    .map(d => d.userId === null || d.userId === user.id || access.admin || access.centers.get(d.centerId) === "manager" ? d : { ...d, reason: "" });
  return { institution, institutions: institutionRows, categories: categoryRows, centers: shownCenters, daysOff, me, deleted: access.admin ? await recentlyDeleted() : null };
}

/** Administrators: what was deleted in the last 30 days and can still be restored. */
async function recentlyDeleted() {
  const from = restoreFrom();
  const db = getDb();
  const gone = await db.select({ id: institutions.id, name: institutions.name, deletedAt: institutions.deletedAt }).from(institutions)
    .where(gt(institutions.deletedAt, from)).orderBy(sql`${institutions.deletedAt} desc`);
  // A center deleted with its institution comes back with it, so only centers deleted on their own are listed.
  const goneCenters = await db.select({ id: centers.id, name: centers.name, institution: institutions.name, deletedAt: centers.deletedAt }).from(centers)
    .innerJoin(institutions, eq(institutions.id, centers.institutionId))
    .where(and(gt(centers.deletedAt, from), isNull(institutions.deletedAt))).orderBy(sql`${centers.deletedAt} desc`);
  return { institutions: gone, centers: goneCenters, days: restoreDays };
}

/** One center's page: details, value tiers and staff. Administrators and that center's managers only. */
export async function centerDetail(user: SignedInUser, centerId: string) {
  const access = await accessFor(user);
  await needManagedCenter(access, centerId);
  const db = getDb();
  const [center] = await db.select({ id: centers.id, institutionId: centers.institutionId, name: centers.name, code: centers.code, city: centers.city, address: centers.address, phone: centers.phone, active: centers.active, logoHash: centers.logoHash, theme: centers.theme, callDays: centers.callDays, callWindows: centers.callWindows })
    .from(centers).where(eq(centers.id, centerId)).limit(1);
  const categoryRows = await db.select({ id: categories.id, name: categories.name, active: categories.active }).from(categories)
    .where(eq(categories.centerId, centerId)).orderBy(categories.position, categories.name);
  const tiers = await db.select({ id: valueTiers.id, label: valueTiers.label, minValue: valueTiers.minValue }).from(valueTiers)
    .where(eq(valueTiers.centerId, centerId)).orderBy(sql`${valueTiers.minValue} desc`);
  // Deactivated people stay listed (under Inactive), so they can be brought back.
  const staff = await db.select({ id: users.id, name: users.fullName, email: users.email, phone: users.phone, role: staffCenters.role, lastSignInAt: users.lastSignInAt, mustChangePassword: users.mustChangePassword, active: users.active, deactivatedAt: users.deactivatedAt })
    .from(staffCenters).innerJoin(users, eq(users.id, staffCenters.userId))
    .where(eq(staffCenters.centerId, centerId)).orderBy(staffCenters.role, users.fullName);
  return { center, categories: categoryRows, tiers, staff: staff.map(s => ({ ...s, me: s.id === user.id })), daysOff: await upcomingDaysOff([centerId]), canManageManagers: access.admin };
}

/** A center's logo: administrators any center's, staff only those of the centers they work at. */
export async function orgLogo(user: SignedInUser, centerId: string) {
  const access = await accessFor(user);
  if (!access.admin && !access.centers.has(centerId)) return null;
  const [row] = await getDb().select({ logo: centers.logo, type: centers.logoType, hash: centers.logoHash }).from(centers)
    .where(eq(centers.id, centerId)).limit(1);
  return row?.logo && row.type && row.hash ? row : null;
}

/** Names of the staff of this person's institution (the very first administrator, before setup, sees only those without one). */
export async function staffNames(user: SignedInUser) {
  const rows = await getDb().select({ id: users.id, name: users.fullName }).from(users)
    .where(and(eq(users.active, true), user.role === "admin" ? undefined : user.institutionId ? eq(users.institutionId, user.institutionId) : isNull(users.institutionId)));
  return rows.map(r => [String(r.id), r.name] as [string, string]);
}

/* ---------------------------------------------------------------- changing */

type Person = { name: string; email: string; phone: string };
type CenterFields = { name: string; code: string; city: string; address: string; phone: string };
type InstitutionFields = { name: string; shortName: string; phone: string; email: string; address: string; gstNo: string };
type CategoryItem = { id?: string; name: string; active: boolean };
/** A new center with everything it needs: its logo (base64, optional), categories and manager. */
export type NewCenter = { center: CenterFields; logo: string | null; categories: string[]; manager: Person };

export type OrgChange =
  | ({ action: "institution"; id: string } & InstitutionFields)
  | ({ action: "institution_setup"; institution: InstitutionFields } & NewCenter)
  | ({ action: "center_setup"; institutionId: string } & NewCenter)
  | { action: "logo"; centerId: string; data: string | null }
  | { action: "theme"; centerId: string; theme: ThemeKey }
  | { action: "categories"; centerId: string; items: CategoryItem[] }
  | { action: "call_hours"; centerId: string; days: number[]; windows: CallWindow[] }
  | { action: "day_off_add"; centerId: string; userId: number | null; from: string; to: string; reason: string }
  | { action: "day_off_remove"; centerId: string; id: string }
  | ({ action: "center"; id: string; active: boolean } & CenterFields)
  | { action: "delete"; kind: "center" | "institution"; id: string; confirm: string }
  | { action: "restore"; kind: "center" | "institution"; id: string }
  | { action: "tiers"; centerId: string; tiers: Array<{ id?: string; label: string; minValue: number }> }
  | ({ action: "staff_add"; centerId: string; role: CenterRole } & Person)
  | { action: "staff_role"; centerId: string; userId: number; role: CenterRole }
  | { action: "staff_remove"; centerId: string; userId: number }
  | { action: "staff_reset"; centerId: string; userId: number }
  | { action: "staff_active"; centerId: string; userId: number; active: boolean };

type Tx = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];

/** Applies one change. Answers with what the screen should show next; a new or reset password comes back once, here. */
export async function orgUpdate(user: SignedInUser, change: OrgChange): Promise<{ password?: string; id?: string; centerId?: string; moved?: number }> {
  const access = await accessFor(user);
  const db = getDb();
  const adminOnly = () => { if (!access.admin) throw new AppError("Only an administrator can do this.", 403); };
  switch (change.action) {
    case "institution": {
      const { name, shortName, phone, email, address, gstNo } = change;
      await db.update(institutions).set({ name, shortName, phone, email, address, gstNo, updatedAt: now() }).where(eq(institutions.id, await needAdminOf(access, change.id)));
      return {};
    }
    case "institution_setup": {
      // The whole setup in one transaction: the institution, its first center (logo, categories) and that center's
      // manager all exist, or none of them do. Administrators stay outside every institution.
      adminOnly();
      const logo = await checkedLogo(change.logo);
      const at = now();
      const institutionId = newId();
      return db.transaction(async tx => {
        await tx.insert(institutions).values({ id: institutionId, ...change.institution, createdAt: at, updatedAt: at });
        const made = await createCenter(tx, user, institutionId, change, logo);
        return { id: institutionId, ...made };
      });
    }
    case "center_setup": {
      const institutionId = await needAdminOf(access, change.institutionId);
      const logo = await checkedLogo(change.logo);
      return db.transaction(tx => createCenter(tx, user, institutionId, change, logo));
    }
    case "logo": {
      adminOnly();
      const centerId = await needManagedCenter(access, change.centerId);
      const logo = await checkedLogo(change.data);
      await db.update(centers).set({ logo: logo?.bytes ?? null, logoType: logo?.type ?? null, logoHash: logo?.hash ?? null }).where(eq(centers.id, centerId));
      return {};
    }
    case "theme": {
      // The center's manager or an administrator. Only a listed theme is saved (the database checks it too).
      const centerId = await needManagedCenter(access, change.centerId);
      if (!isTheme(change.theme)) throw new AppError("Choose one of the themes.", 400);
      await db.update(centers).set({ theme: change.theme }).where(eq(centers.id, centerId));
      return {};
    }
    case "categories": {
      // The center's manager or an administrator (design option A, 8 Dec).
      const centerId = await needManagedCenter(access, change.centerId);
      uniqueNames(change.items.map(i => i.name));
      await db.transaction(async tx => {
        const existing = await tx.select({ id: categories.id }).from(categories).where(eq(categories.centerId, centerId));
        const mine = new Set(existing.map(r => r.id));
        const kept = change.items.filter(i => i.id && mine.has(i.id)).map(i => i.id!);
        const gone = [...mine].filter(id => !kept.includes(id));
        // A category a sale already uses can only be hidden, so past sales keep their meaning.
        if (gone.length) {
          const [used] = await tx.execute(sql`select c.name from org.categories c where c.id in ${gone} and exists (select 1 from sales.purchases p where c.id = any (p.categories)) limit 1`) as unknown as Array<{ name: string }>;
          if (used) throw new AppError(`"${used.name}" is used by past sales, so it can't be removed. Hide it instead.`, 409);
          await tx.delete(categories).where(and(eq(categories.centerId, centerId), inArray(categories.id, gone)));
        }
        // Names are moved aside first, so swapping two names doesn't trip the one-name-once rule half way.
        if (kept.length) await tx.update(categories).set({ name: sql`${categories.id}` }).where(inArray(categories.id, kept));
        for (const [position, item] of change.items.entries()) {
          if (item.id && mine.has(item.id)) await tx.update(categories).set({ name: item.name, active: item.active, position }).where(eq(categories.id, item.id));
          else await tx.insert(categories).values({ id: newId(), centerId, name: item.name, active: item.active, position, createdAt: now() });
        }
      });
      return {};
    }
    case "call_hours": {
      return saveCallHours(user, await needManagedCenter(access, change.centerId), change);
    }
    case "day_off_add": {
      const centerId = await needManagedCenter(access, change.centerId);
      const added = await addDayOff(user, centerId, change);
      return { id: added.id, moved: added.moved };
    }
    case "day_off_remove": {
      await removeDayOff(await needManagedCenter(access, change.centerId), change.id);
      return {};
    }
    case "center": {
      adminOnly();
      const institutionId = await institutionOf(change.id);
      const values = { name: change.name, code: change.code.toUpperCase(), city: change.city, address: change.address, phone: change.phone, active: change.active };
      try {
        const updated = await db.update(centers).set(values).where(and(eq(centers.id, change.id), eq(centers.institutionId, institutionId))).returning({ id: centers.id });
        if (!updated.length) throw new AppError("This center no longer exists.", 404);
      } catch (e) { throw uniqueAs(e, "Another center already uses this code."); }
      return {};
    }
    case "delete": {
      adminOnly();
      const at = now();
      const table = change.kind === "center" ? centers : institutions;
      const [row] = await db.select({ name: table.name }).from(table).where(and(eq(table.id, change.id), isNull(table.deletedAt))).limit(1);
      if (!row) throw new AppError("This is already deleted. Reload the page.", 404);
      if (change.confirm.trim().toLowerCase() !== row.name.trim().toLowerCase()) throw new AppError("Type the name exactly as shown to confirm.", 400);
      await db.transaction(async tx => {
        let ids = [change.id];
        if (change.kind === "institution") {
          await tx.update(institutions).set({ deletedAt: at }).where(eq(institutions.id, change.id));
          ids = (await tx.select({ id: centers.id }).from(centers).where(and(eq(centers.institutionId, change.id), isNull(centers.deletedAt)))).map(c => c.id);
        }
        if (ids.length) await closeCenters(tx, ids, at);
      });
      return {};
    }
    case "restore": {
      adminOnly();
      const from = restoreFrom();
      try {
        await db.transaction(async tx => {
          if (change.kind === "institution") {
            const [row] = await tx.select({ deletedAt: institutions.deletedAt }).from(institutions).where(and(eq(institutions.id, change.id), gt(institutions.deletedAt, from))).limit(1);
            if (!row) throw new AppError(`This can no longer be restored (after ${restoreDays} days it's gone for good).`, 404);
            await tx.update(institutions).set({ deletedAt: null }).where(eq(institutions.id, change.id));
            // Its centers deleted with it (same moment) come back too, still closed.
            await tx.update(centers).set({ deletedAt: null }).where(and(eq(centers.institutionId, change.id), eq(centers.deletedAt, row.deletedAt!)));
          } else {
            const [row] = await tx.select({ id: centers.id, gone: institutions.deletedAt }).from(centers).innerJoin(institutions, eq(institutions.id, centers.institutionId))
              .where(and(eq(centers.id, change.id), gt(centers.deletedAt, from))).limit(1);
            if (!row) throw new AppError(`This can no longer be restored (after ${restoreDays} days it's gone for good).`, 404);
            if (row.gone) throw new AppError("Restore its institution first.", 409);
            await tx.update(centers).set({ deletedAt: null }).where(eq(centers.id, change.id));
          }
        });
      } catch (e) { throw uniqueAs(e, "Another center now uses this center's code. Change that one's code first."); }
      return {};
    }
    case "tiers": {
      const centerId = await needManagedCenter(access, change.centerId);
      const labels = new Set(change.tiers.map(t => t.label.toLowerCase()));
      const mins = new Set(change.tiers.map(t => t.minValue));
      if (labels.size !== change.tiers.length) throw new AppError("Give each tier a different name.", 400);
      if (mins.size !== change.tiers.length) throw new AppError("Give each tier a different starting amount.", 400);
      if (!mins.has(0)) throw new AppError("One tier must start at ₹0, so every customer has a tier.", 400);
      // Tiers keep their ids, so a tier's Meta list stays the same list when its name or amount changes. A deleted tier's
      // list is emptied in Meta by the next run.
      await db.transaction(async tx => {
        const existing = new Set((await tx.select({ id: valueTiers.id }).from(valueTiers).where(eq(valueTiers.centerId, centerId))).map(r => r.id));
        const kept = change.tiers.filter(t => t.id && existing.has(t.id)).map(t => t.id!);
        const gone = [...existing].filter(id => !kept.includes(id));
        if (gone.length) await tx.delete(valueTiers).where(inArray(valueTiers.id, gone));
        // Moved aside first, so swapping two names or amounts doesn't trip the one-each rules half way.
        for (const [i, id] of kept.entries()) await tx.update(valueTiers).set({ label: id, minValue: 1_000_000_000_000 + i }).where(eq(valueTiers.id, id));
        for (const t of change.tiers) {
          if (t.id && existing.has(t.id)) await tx.update(valueTiers).set({ label: t.label, minValue: t.minValue, updatedBy: user.id, updatedAt: now() }).where(eq(valueTiers.id, t.id));
          else await tx.insert(valueTiers).values({ id: newId(), centerId, label: t.label, minValue: t.minValue, updatedBy: user.id, updatedAt: now() });
        }
      });
      return {};
    }
    case "staff_add": {
      const centerId = await needManagedCenter(access, change.centerId);
      const institutionId = await institutionOf(centerId);
      if (change.role === "manager" && !access.admin) throw new AppError("Only an administrator can add a manager.", 403);
      const password = await db.transaction(tx => addPerson(tx, user, institutionId, centerId, change, change.role));
      return { password };
    }
    case "staff_role": {
      if (!access.admin) throw new AppError("Only an administrator can do this.", 403);
      const centerId = await needManagedCenter(access, change.centerId);
      await db.update(staffCenters).set({ role: change.role }).where(and(eq(staffCenters.centerId, centerId), eq(staffCenters.userId, change.userId)));
      return {};
    }
    case "staff_remove": {
      const centerId = await needManagedCenter(access, change.centerId);
      await needStaffMember(access, user, centerId, change.userId);
      await db.transaction(async tx => {
        await tx.delete(staffCenters).where(and(eq(staffCenters.centerId, centerId), eq(staffCenters.userId, change.userId)));
        // Someone left with no center can't sign in any more (their open sessions end at once: userFor checks active).
        const [left] = await tx.select({ n: sql<number>`count(*)::int` }).from(staffCenters).where(eq(staffCenters.userId, change.userId));
        if (!left?.n) await tx.update(users).set({ active: false, deactivatedAt: now() }).where(and(eq(users.id, change.userId), eq(users.role, "member")));
      });
      return {};
    }
    case "staff_reset": {
      const centerId = await needManagedCenter(access, change.centerId);
      await needStaffMember(access, user, centerId, change.userId);
      const password = temporaryPassword();
      // A new passwordChangedAt ends every session and trusted browser of that person.
      await db.update(users).set({ passwordHash: await hashPassword(password), passwordChangedAt: now(), mustChangePassword: true }).where(eq(users.id, change.userId));
      return { password };
    }
    case "staff_active": {
      const centerId = await needManagedCenter(access, change.centerId);
      await needStaffMember(access, user, centerId, change.userId);
      // A manager may switch off only someone who works nowhere but at centers this manager runs.
      if (!access.admin) {
        const elsewhere = await db.select({ centerId: staffCenters.centerId }).from(staffCenters).where(eq(staffCenters.userId, change.userId));
        if (elsewhere.some(c => access.centers.get(c.centerId) !== "manager")) throw new AppError("They also work at another center. Remove them from this one instead.", 403);
      }
      if (!change.active) {
        // Signed out at once: every request checks that the account is active.
        await db.update(users).set({ active: false, deactivatedAt: now() }).where(and(eq(users.id, change.userId), eq(users.role, "member")));
        return {};
      }
      const password = temporaryPassword();
      await db.update(users).set({ active: true, deactivatedAt: null, passwordHash: await hashPassword(password), passwordChangedAt: now(), mustChangePassword: true })
        .where(and(eq(users.id, change.userId), eq(users.role, "member")));
      return { password };
    }
  }
}

/** The center, its logo and categories, and its manager. Inside the caller's transaction. */
async function createCenter(tx: Tx, user: SignedInUser, institutionId: string, input: NewCenter, logo: Logo | null) {
  if (!input.categories.length) throw new AppError("Add at least one category.", 400);
  uniqueNames(input.categories);
  const centerId = newId();
  const at = now();
  try {
    await tx.insert(centers).values({ id: centerId, institutionId, ...input.center, code: input.center.code.toUpperCase(), active: true, createdAt: at,
      logo: logo?.bytes ?? null, logoType: logo?.type ?? null, logoHash: logo?.hash ?? null });
  } catch (e) { throw uniqueAs(e, "Another center of this institution already uses this code."); }
  await tx.insert(categories).values(input.categories.map((name, position) => ({ id: newId(), centerId, name, position, active: true, createdAt: at })));
  const password = await addPerson(tx, user, institutionId, centerId, input.manager, "manager");
  return { centerId, password };
}

/** Adds a person to a center: a new account, or someone already in this institution (brought back if switched off). */
async function addPerson(tx: Tx, user: SignedInUser, institutionId: string, centerId: string, person: Person, role: CenterRole) {
  const email = person.email.toLowerCase();
  const [existing] = await tx.select({ id: users.id, institutionId: users.institutionId, active: users.active, role: users.role }).from(users).where(eq(users.email, email)).limit(1);
  if (existing) {
    // Nobody else's account is touched, and the answer doesn't say whether the address is used elsewhere.
    if (existing.institutionId !== institutionId || existing.role === "admin") throw new AppError(`${email} can't be added here. Use another e-mail.`, 409);
    let password: string | undefined;
    if (!existing.active) {
      // Coming back after being removed or switched off: a new password, chosen again by them on first sign-in.
      password = temporaryPassword();
      await tx.update(users).set({ active: true, deactivatedAt: null, fullName: person.name, phone: person.phone || null, passwordHash: await hashPassword(password), passwordChangedAt: now(), mustChangePassword: true }).where(eq(users.id, existing.id));
    }
    await tx.insert(staffCenters).values({ userId: existing.id, centerId, role, addedBy: user.id, addedAt: now() }).onConflictDoNothing();
    return password;
  }
  const password = temporaryPassword();
  const at = now();
  const [created] = await tx.insert(users).values({
    fullName: person.name, email, phone: person.phone || null, role: "member", institutionId, passwordHash: await hashPassword(password),
    passwordChangedAt: at, mustChangePassword: true, addedBy: user.id, createdAt: at,
  }).returning({ id: users.id });
  await tx.insert(staffCenters).values({ userId: created.id, centerId, role, addedBy: user.id, addedAt: at });
  return password;
}

/**
 * Deleting centers: closed and hidden, their Meta lists switched off (emptied in Meta on the next run) and their link to
 * an ad account removed, and anyone left with no open center signed out (switched off; brought back from Inactive).
 */
async function closeCenters(tx: Tx, ids: string[], at: string) {
  await tx.update(centers).set({ deletedAt: at, active: false }).where(inArray(centers.id, ids));
  await tx.execute(sql`update sales.meta_lists set enabled = false where center_id in ${ids}`);
  await tx.execute(sql`delete from meta_ads.center_accounts where center_id in ${ids}`);
  await tx.execute(sql`update accounts.users u set active = false, deactivated_at = ${at}
    where u.role = 'member' and u.active and u.id in (select user_id from org.staff_centers where center_id in ${ids})
      and not exists (select 1 from org.staff_centers s join org.centers c on c.id = s.center_id where s.user_id = u.id and c.active and c.deleted_at is null)`);
}

/** The daily job: centers deleted more than 30 days ago lose their staff and logo for good (the rows stay for past sales). */
export async function purgeDeleted() {
  const result = await getDb().execute(sql`
    with gone as (select id from org.centers where deleted_at is not null and deleted_at <= ${restoreFrom()}),
    links as (delete from org.staff_centers where center_id in (select id from gone) returning user_id),
    tiers as (delete from org.value_tiers where center_id in (select id from gone) returning id),
    logos as (update org.centers set logo = null, logo_type = null, logo_hash = null where id in (select id from gone) and logo is not null returning id)
    select (select count(*)::int from links) links, (select count(*)::int from logos) logos`);
  return (result as unknown as Array<{ links: number; logos: number }>)[0];
}

function uniqueNames(names: string[]) {
  const seen = new Set<string>();
  for (const name of names) {
    const key = name.trim().toLowerCase();
    if (seen.has(key)) throw new AppError(`"${name}" is in the list twice.`, 400);
    seen.add(key);
  }
}

type Logo = { bytes: Buffer; type: string; hash: string };
/** A logo sent as base64, checked here whatever the browser did: at most 64 KB and really a PNG, JPEG or WebP. */
async function checkedLogo(data: string | null): Promise<Logo | null> {
  if (data === null) return null;
  const bytes = Buffer.from(data, "base64");
  if (bytes.length > 64 * 1024) throw new AppError("This logo is too large. Use a smaller picture.", 413);
  const type = imageType(bytes);
  if (!type) throw new AppError("Use a PNG, JPEG or WebP picture.", 415);
  const hash = Buffer.from(await crypto.subtle.digest("SHA-256", bytes)).toString("hex").slice(0, 16);
  return { bytes, type, hash };
}

/** The person works at this center, isn't the one asking, and (for a manager asking) is sales staff. */
async function needStaffMember(access: Access, user: SignedInUser, centerId: string, userId: number) {
  if (userId === user.id) throw new AppError("You can't do this to your own account here.", 400);
  const [row] = await getDb().select({ role: staffCenters.role, account: users.role }).from(staffCenters).innerJoin(users, eq(users.id, staffCenters.userId))
    .where(and(eq(staffCenters.centerId, centerId), eq(staffCenters.userId, userId))).limit(1);
  if (!row) throw new AppError("This person doesn't work at this center.", 404);
  if (row.account === "admin" || (!access.admin && row.role !== "sales")) throw new AppError("Only an administrator can do this.", 403);
}

/** 12 letters and digits, without look-alikes (0/O, 1/l/I), from the system's secure random source. */
export function temporaryPassword(length = 12) {
  const alphabet = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const limit = 256 - (256 % alphabet.length);
  let out = "";
  while (out.length < length) {
    for (const byte of crypto.getRandomValues(new Uint8Array(length * 2))) {
      if (byte < limit && out.length < length) out += alphabet[byte % alphabet.length];
    }
  }
  return out;
}

/** The picture's real type from its first bytes, whatever the browser called it. */
function imageType(bytes: Buffer) {
  if (bytes.length > 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length > 12 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  return null;
}

/** A unique-index clash as a plain message; anything else unchanged. */
function uniqueAs(error: unknown, message: string) {
  const code = (error as { code?: string; cause?: { code?: string } })?.code ?? (error as { cause?: { code?: string } })?.cause?.code;
  return code === "23505" ? new AppError(message, 409) : error;
}
