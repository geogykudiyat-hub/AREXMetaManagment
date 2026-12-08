import { and, eq, gte, inArray, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { centers, daysOff, staffCenters, users } from "@/db/schema";
import { calendarProblem, calendarWith, istDate, slotFrom, timeText, type CallWindow, type DayOff } from "@/lib/enquiry-schedule";
import { AppError, type SignedInUser } from "@/lib/session";

/**
 * Call hours and days off (design option A, 8 Dec 2026). A center's manager or an administrator sets the hours and adds
 * days off; who may is checked by the caller (lib/org.ts needManagedCenter). Everything here stays inside that one
 * center: closing it, or marking someone away from it, moves only that center's calls. Saving a day off moves the open
 * calls due on those days (and, when it starts today, the ones already overdue) to the next open call time; saving new
 * hours moves the planned calls that no longer fall in them. Both run in one transaction, with a line in each
 * enquiry's history. Calls already moved stay moved if the day off is removed.
 */

const DAY = 86_400_000;
const today = () => istDate(Date.now());
const dayText = (ms: number) => new Date(ms).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short" });
export type Tx = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];
/** `fresh`: a new enquiry not tried yet, whose end is its reply-within time (30 minutes), not a part of the day's end. */
export type Due = { id: string; ownerId: string; dueAt: string | Date; dueEnd: string | Date | null; fresh?: boolean };
/** A time from the database, which may come back as a Date or as text, to the exact millisecond. */
const ms = (v: string | Date) => v instanceof Date ? v.getTime() : Date.parse(v);
const offColumns = { id: daysOff.id, centerId: daysOff.centerId, userId: daysOff.userId, from: daysOff.fromDate, to: daysOff.toDate, reason: daysOff.reason, moved: daysOff.moved };

/** Days off that haven't ended, for these centers (null: every center): closures and the absences from them. */
export async function upcomingDaysOff(centerIds: string[] | null): Promise<DayOff[]> {
  if (centerIds && !centerIds.length) return [];
  return getDb().select(offColumns).from(daysOff)
    .where(and(gte(daysOff.toDate, today()), centerIds ? inArray(daysOff.centerId, centerIds) : undefined)).orderBy(daysOff.fromDate);
}

/**
 * Re-plans these calls of one center by its hours and days off, and writes why in each one's history:
 *   * with `after`, each moves to the first open call time from then (days off: past the last day off);
 *   * otherwise a call still to come moves when its time isn't open any more, and an overdue one only when today isn't
 *     open for it (it is still called today otherwise);
 *   * a call whose part of the day now ends sooner or later keeps its time but ends with it, with no history line
 *     (a fresh enquiry keeps its own reply-within end, moved or not).
 * Exported for transfers (lib/enquiry-transfer.ts), which re-plan the calls they hand to someone else.
 */
export async function moveCalls(tx: Tx, actorId: number, centerId: string, due: Due[], why: string, after = 0) {
  if (!due.length) return 0;
  const [hours] = await tx.select({ days: centers.callDays, windows: centers.callWindows }).from(centers).where(eq(centers.id, centerId)).limit(1);
  const off = await tx.select(offColumns).from(daysOff).where(and(eq(daysOff.centerId, centerId), gte(daysOff.toDate, istDate(Date.now() - DAY))));
  const now = Date.now();
  const moves = due.flatMap((d): Array<{ id: string; due_at: string; due_end: string; detail: string | null }> => {
    const cal = calendarWith(hours, off, centerId, d.ownerId);
    const dueAt = ms(d.dueAt); const dueEnd = d.dueEnd ? ms(d.dueEnd) : null;
    let slot;
    if (after) slot = slotFrom(Math.max(after, dueAt), cal);
    else if (dueAt < now) {
      const today = slotFrom(now, cal);
      if (istDate(today.start) === istDate(now)) return [];
      slot = today;
    } else slot = slotFrom(dueAt, cal);
    if (slot.start === dueAt) {
      // Same time; a part of the day that now ends sooner or later changes only its end.
      if (after || d.fresh || dueEnd === null || dueEnd === slot.end) return [];
      return [{ id: d.id, due_at: new Date(dueAt).toISOString(), due_end: new Date(slot.end).toISOString(), detail: null }];
    }
    const window = cal.windows[slot.window];
    // A fresh enquiry keeps its reply-within length; any other call ends with its part of the day.
    const end = d.fresh && dueEnd !== null && dueEnd > dueAt ? slot.start + (dueEnd - dueAt) : slot.end;
    return [{ id: d.id, due_at: new Date(slot.start).toISOString(), due_end: new Date(end).toISOString(),
      detail: `${why}. Now ${dayText(slot.start)}, ${window.name} (${timeText(window.from)}–${timeText(window.to)})` }];
  });
  if (!moves.length) return 0;
  const rows = JSON.stringify(moves);
  await tx.execute(sql`
    update enquiries.enquiries e set due_at = x.due_at, due_end = x.due_end, alerted = '{}', version = e.version + 1, updated_at = now()
    from jsonb_to_recordset(${rows}::jsonb) as x(id text, due_at timestamptz, due_end timestamptz) where e.id = x.id`);
  await tx.execute(sql`
    insert into enquiries.enquiry_events (enquiry_id, actor_id, action, detail)
    select x.id, ${String(actorId)}, 'Call moved', x.detail from jsonb_to_recordset(${rows}::jsonb) as x(id text, detail text) where x.detail is not null`);
  // Every screen showing these enquiries reloads on its next pulse.
  const changed = new Set(moves.map(m => m.id));
  const touched = [...new Set(due.filter(d => changed.has(d.id)).map(d => d.ownerId))];
  await tx.execute(sql`select enquiries.enq_touch(array[${sql.join(touched.map(o => sql`${o}`), sql`, `)}]::text[])`);
  return moves.filter(m => m.detail !== null).length;
}

/**
 * The server's own check of a call time a browser sends (lib/enquiries.ts), as a phone may hold hours or days off a
 * few minutes old. A new enquiry is first called at once, unless today is a day off for it: then at the next open
 * time, keeping its reply-within length. A saved call must fall in an open part of the day; if not, it moves to the
 * next one. Returns the times to use instead, with why, or null when the time stands.
 */
export async function fitDueTime(centerId: unknown, ownerId: unknown, dueAt: unknown, dueEnd: unknown, mode: "create" | "save") {
  if (typeof centerId !== "string" || typeof dueAt !== "string") return null;
  const at = Date.parse(dueAt);
  if (Number.isNaN(at)) return null;
  const db = getDb();
  const [hours] = await db.select({ days: centers.callDays, windows: centers.callWindows }).from(centers).where(eq(centers.id, centerId)).limit(1);
  const off = await db.select(offColumns).from(daysOff).where(and(eq(daysOff.centerId, centerId), gte(daysOff.toDate, istDate(at - DAY))));
  const cal = calendarWith(hours, off, centerId, typeof ownerId === "string" || typeof ownerId === "number" ? ownerId : null);
  if (mode === "create" && !cal.off?.includes(istDate(at))) return null;
  const slot = slotFrom(at, cal);
  if (slot.start === at) return null;
  const end = typeof dueEnd === "string" && !Number.isNaN(Date.parse(dueEnd)) ? Date.parse(dueEnd) : null;
  const window = cal.windows[slot.window];
  return {
    due_at: new Date(slot.start).toISOString(),
    due_end: new Date(mode === "create" && end !== null && end > at ? slot.start + (end - at) : slot.end).toISOString(),
    why: `${mode === "create" ? "Today is a day off here (center closed or handler away)" : "That time isn't open here (hours or days off changed)"}. Now ${dayText(slot.start)}, ${window.name} (${timeText(window.from)}–${timeText(window.to)})`,
  };
}

/** Saves a center's call hours and moves its planned calls that no longer fall in them. Returns how many moved. */
export async function saveCallHours(user: SignedInUser, centerId: string, hours: { days: number[]; windows: CallWindow[] }) {
  const days = [...new Set(hours.days)].sort((a, b) => a - b);
  const windows = hours.windows.map(w => ({ name: w.name.trim(), from: w.from, to: w.to })).sort((a, b) => a.from - b.from);
  const problem = calendarProblem({ days, windows });
  if (problem) throw new AppError(problem, 400);
  return getDb().transaction(async tx => {
    await tx.update(centers).set({ callDays: days, callWindows: windows }).where(eq(centers.id, centerId));
    // Calls still to come; overdue ones are already in the queue and stay there.
    const due = await tx.execute(sql`
      select id, owner_id "ownerId", due_at "dueAt", due_end "dueEnd", (track = 'new' and jsonb_array_length(tries) = 0) fresh from enquiries.enquiries
      where status = 'OPEN' and center_id = ${centerId} and due_at >= now() for update`) as unknown as Due[];
    return { moved: await moveCalls(tx, user.id, centerId, due, "Call hours changed") };
  });
}

export async function addDayOff(user: SignedInUser, centerId: string, input: { userId: number | null; from: string; to: string; reason: string }) {
  const { from, to } = input;
  if (from < today()) throw new AppError("Choose today or a later day.", 400);
  if (to < from) throw new AppError("The last day can't be before the first.", 400);
  if (Date.parse(to) - Date.parse(from) > 60 * DAY) throw new AppError("Add at most 61 days at a time.", 400);
  if (Date.parse(from) - Date.parse(today()) > 366 * DAY) throw new AppError("Choose a day within the next year.", 400);
  const db = getDb();
  let person = "";
  if (input.userId !== null) {
    const [row] = await db.select({ name: users.fullName }).from(staffCenters).innerJoin(users, eq(users.id, staffCenters.userId))
      .where(and(eq(staffCenters.centerId, centerId), eq(staffCenters.userId, input.userId), eq(users.active, true))).limit(1);
    if (!row) throw new AppError("This person doesn't work at this center.", 404);
    person = row.name;
  }
  const id = crypto.randomUUID();
  const reason = input.reason.trim();
  return db.transaction(async tx => {
    await tx.insert(daysOff).values({ id, centerId, userId: input.userId, fromDate: from, toDate: to, reason, createdBy: user.id, createdAt: new Date().toISOString() });

    // This center's open calls due on those days (the person's own, when someone is away). From today, the ones
    // already overdue too: nobody would call them while the center is closed or the person is away.
    const start = new Date(Date.parse(`${from}T00:00:00+05:30`)).toISOString();
    const end = Date.parse(`${to}T00:00:00+05:30`) + DAY;
    const due = await tx.execute(sql`
      select id, owner_id "ownerId", due_at "dueAt", due_end "dueEnd", (track = 'new' and jsonb_array_length(tries) = 0) fresh from enquiries.enquiries
      where status = 'OPEN' and center_id = ${centerId} and due_at < ${new Date(end).toISOString()}::timestamptz
        ${from === today() ? sql`` : sql`and due_at >= ${start}::timestamptz`}
        ${input.userId === null ? sql`` : sql`and owner_id = ${String(input.userId)}`}
      for update`) as unknown as Due[];
    const why = input.userId === null ? `Center closed${reason ? ` (${reason})` : ""}` : `${person} is away`;
    const moved = await moveCalls(tx, user.id, centerId, due, why, Math.max(end, Date.now()));
    if (moved) await tx.update(daysOff).set({ moved }).where(eq(daysOff.id, id));
    return { id, moved };
  });
}

/** Takes a day off away. Calls already moved stay where they are. */
export async function removeDayOff(centerId: string, id: string) {
  const removed = await getDb().delete(daysOff).where(and(eq(daysOff.id, id), eq(daysOff.centerId, centerId))).returning({ id: daysOff.id });
  if (!removed.length) throw new AppError("This day off was already removed. Reload the page.", 404);
}
