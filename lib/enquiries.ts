import { sql } from "drizzle-orm";
import { getDb } from "@/db";
import { advertChoices, advertColumns, advertFor } from "@/lib/ad-source";
import { fitDueTime } from "@/lib/days-off";
import { managerReaches, managersCenters, transferEnquiries, transferOptions } from "@/lib/enquiry-transfer";
import { enquiryCenter, viewCenterIds, viewOwners } from "@/lib/org";
import { prepareSale, recordEnquirySale, removeEnquirySale, type Sale } from "@/lib/customers";
import { AppError, type SignedInUser } from "@/lib/session";

/**
 * The one way the app reaches the enquiries functions (db/migrations/0001_enquiries.sql).
 *
 * Those functions trust whatever `owner`, `me` and `actor` they are given, so they are never taken from the browser:
 *   * `me` and `actor` are always the signed-in person.
 *   * A member (not an administrator) only ever sees and changes their own enquiries: `owner` is forced to them.
 *   * Phone numbers in report rows, and money figures, are for administrators only.
 *   * Functions that move many enquiries at once, change settings or talk to Meta are for administrators, and the
 *     ones fed by the shop (orders, carts, stock) only for the server's own jobs (runEnquiriesJob).
 */

type Payload = Record<string, unknown>;

/** Every staff member. The scoping below decides what each sees. */
const staffCalls = new Set([
  "enq_list", "enq_pulse", "enq_next", "enq_get", "enq_phone", "enq_customer", "enq_contacts", "enq_contacts_mark",
  "enq_told", "enq_create", "enq_save", "enq_settings", "enq_report", "enq_report_rows", "enq_asked", "enq_alert_clear",
  // Administrators and center managers (lib/enquiry-transfer.ts refuses everyone else).
  "enq_transfer_options", "enq_transfer",
  // The campaigns to choose from for an Ad enquiry: names only (lib/ad-source.ts).
  "enq_adverts",
]);
/** Administrators only. */
const adminCalls = new Set([
  "enq_settings_save", "enq_handover", "enq_match", "enq_number_flags", "enq_audiences", "enq_audience_save",
  "enq_audience_diff", "enq_audience_blocked", "enq_audience_members", "enq_forget",
]);
/** The server's own jobs: the shop's orders, carts and stock, schedules, alerts, Meta list syncing and clean-up. */
const jobCalls = new Set([
  "enq_orders", "enq_cancelled", "enq_carts_gone", "enq_restocked", "enq_short", "enq_open_schedules", "enq_set_due",
  "enq_alerts_due", "enq_missed_cancelled", "enq_missed_orders", "enq_forget", "enq_audiences", "enq_audience_save",
  "enq_audience_diff", "enq_audience_blocked", "enq_audience_members",
]);
/** Reads that a member may only make about their own enquiries. */
const ownerScoped = new Set(["enq_list", "enq_pulse", "enq_next", "enq_get", "enq_customer", "enq_told", "enq_report", "enq_report_rows"]);

/** Reads that an administrator's chosen institution or center narrows (db/migrations/0009_admin_view.sql). */
const viewScoped = new Set(["enq_list", "enq_pulse", "enq_next", "enq_report", "enq_report_rows"]);

/** Reads whose answer depends on the time of day: the server supplies the times, in India time, not the browser. */
const timed = new Set(["enq_list", "enq_next", "enq_pulse"]);
const istOffsetMs = 5.5 * 3600_000;
const dayMs = 86_400_000;

/** Now, the end of today, tomorrow and the coming week in India time (no daylight saving), and a 5-minute slot. */
export function timeWindows(now = Date.now()) {
  const todayEnd = Math.floor((now + istOffsetMs) / dayMs) * dayMs + dayMs - istOffsetMs;
  return {
    now: new Date(now).toISOString(),
    today_end: new Date(todayEnd).toISOString(),
    tomorrow_end: new Date(todayEnd + dayMs).toISOString(),
    week_end: new Date(todayEnd + 7 * dayMs).toISOString(),
    week: new Date(todayEnd - 7 * dayMs).toISOString(),
    // Part of the pulse's revision, so a screen reloads when time alone moves an enquiry from due to over.
    slot: String(Math.floor(now / 300_000)),
  };
}

/** Staff ids in the enquiries tables are the text of accounts.users.id. */
export const staffId = (user: Pick<SignedInUser, "id">) => String(user.id);

async function run<T>(fn: string, payload: Payload, db: Pick<ReturnType<typeof getDb>, "execute"> = getDb()): Promise<T> {
  // fn is always one of the names above, never text from a request, so it is safe to place in the query.
  // Sent as text and turned into JSON by Postgres: sent as JSON, the driver would encode the string a second time.
  const rows = await db.execute(sql`select enquiries.${sql.raw(fn)}(${JSON.stringify(payload)}::text::jsonb) as r`);
  const value = (rows as unknown as Array<{ r: unknown }>)[0]?.r;
  return (typeof value === "string" ? JSON.parse(value) : value) as T;
}

/** Calls one enquiries function for a signed-in person, with what they may see and do filled in here. */
export async function callEnquiries<T = unknown>(user: SignedInUser, fn: string, input: Payload = {}): Promise<T> {
  const admin = user.role === "admin";
  if (!staffCalls.has(fn) && !(admin && adminCalls.has(fn))) throw new AppError("You can't do this.", 403);
  const me = staffId(user);
  // Transfers are worked out on the server, not by an enquiries function (lib/enquiry-transfer.ts).
  const ids = Array.isArray(input.ids) ? input.ids.filter((id): id is string => typeof id === "string") : [];
  if (fn === "enq_transfer_options") return transferOptions(user, ids) as Promise<T>;
  if (fn === "enq_adverts") return advertChoices(user, input.center) as Promise<T>;
  if (fn === "enq_transfer") {
    const text = (value: unknown) => typeof value === "string" ? value : "";
    return transferEnquiries(user, { ids, centerId: text(input.centerId), ownerId: text(input.ownerId), note: text(input.note) }) as Promise<T>;
  }
  const p: Payload = { ...input, me, actor: me };
  // Never taken from the browser: only the server fills these in (an administrator's view, a manager's centers).
  delete p.centers; delete p.owners; delete p.view; delete p.advert;
  if (timed.has(fn)) Object.assign(p, timeWindows());

  if (!admin && ownerScoped.has(fn)) {
    // A manager's "My centers" in the call queue (no owner asked for): every enquiry at the centers they manage.
    const managed = fn === "enq_list" && input.owner === undefined ? await managersCenters(user) : [];
    if (managed.length) { delete p.owner; delete p.by; p.centers = managed; p.owners = []; }
    // A manager opening an enquiry at a center they manage (to work on it or transfer it).
    else if ((fn === "enq_get" || fn === "enq_told") && await managerReaches(user, input.id)) { delete p.owner; delete p.by; }
    else { p.owner = me; delete p.by; }
  }
  if (admin && viewScoped.has(fn) && user.view?.chosen && user.view.institutionId) {
    // Enquiries are shown by the center they were registered to; older ones without a center by their owner.
    const [centerIds, owners] = await Promise.all([viewCenterIds(user), viewOwners(user)]);
    p.centers = centerIds ?? []; p.owners = owners ?? [];
    p.view = `${user.view.institutionId}:${user.view.centerId ?? ""}`;
  }
  // Saving contacts is about one's own phone, whoever asks.
  if (fn === "enq_contacts" || fn === "enq_contacts_mark") p.owner = me;
  if (fn === "enq_report_rows" && !admin) p.phones = false;
  if (fn === "enq_report" && !admin) p.money = false;

  if (fn === "enq_create") {
    const row = { ...(input.row as Payload | undefined) };
    if (typeof row.id !== "string" || typeof row.request_key !== "string") throw new AppError("This enquiry is missing its id.", 400);
    row.created_by = me;
    // The center it is registered to: checked against what this person may register to (lib/org.ts).
    row.center_id = await enquiryCenter(user, row.center_id);
    // Every enquiry is kept in its center's own table (db/migrations/0019), so one needs a center.
    if (!row.center_id) throw new AppError("Add a center first: every enquiry belongs to one.", 409);
    if (!admin || typeof row.owner_id !== "string") row.owner_id = me;
    if (row.owner_id !== me) { row.assigned_by = me; }
    // Checked here too: the browser may hold days off a few minutes old.
    for (const column of advertColumns) delete row[column];
    if (row.source === "AD" && input.advert) {
      const advert = await advertFor(row.center_id as string, input.advert);
      Object.assign(row, advert.set);
      p.events = [...(Array.isArray(p.events) ? p.events : []), ["Campaign", advert.words]];
    }
    const fit = await fitDueTime(row.center_id as string, row.owner_id as string, row.due_at, row.due_end, "create");
    if (fit) { row.due_at = fit.due_at; row.due_end = fit.due_end; p.events = [...(Array.isArray(p.events) ? p.events : []), ["Call moved", fit.why]]; }
    p.row = row;
  }

  if (fn === "enq_save") {
    if (typeof input.id !== "string") throw new AppError("Choose an enquiry.", 400);
    const set = { ...(input.set as Payload | undefined) };
    // Columns only the server's own steps write: a sale, its order, alerts and the numbering.
    // Who handles it and at which center change only by a transfer (lib/enquiry-transfer.ts), which checks both.
    for (const column of ["center_id", "owner_id", "assigned_at", "assigned_by"]) delete set[column];
    for (const column of ["id", "no", "request_key", "version", "order_id", "order_no", "won_at", "sold_by", "alerted", "prior", "created_at", "created_by", "updated_at", ...advertColumns]) delete set[column];
    // Until the shop's orders are connected, a sale is marked by hand: the server records when and by whom.
    if (set.status === "WON") {
      const value = Number(set.won_value);
      if (!Number.isInteger(value) || value < 0) throw new AppError("Enter the sale amount in whole rupees.", 400);
      Object.assign(set, { won_value: value, won_at: new Date().toISOString(), sold_by: me, stage: 6 });
    } else delete set.won_value;
    if (!admin) {
      // A member changes only their own enquiries; a manager also those at the centers they manage.
      const own = await run<unknown>("enq_get", { id: input.id, owner: me, bare: true });
      if (!own && !await managerReaches(user, input.id)) throw new AppError("This enquiry isn't yours, or it no longer exists.", 404);
    }
    // Which campaign it came from, checked against the center's own ad account.
    if (input.advert) {
      const [at] = await getDb().execute(sql`select center_id, source from enquiries.enquiries where id = ${input.id}`) as unknown as Array<{ center_id: string; source: string }>;
      if (at?.source !== "AD") throw new AppError("Only an enquiry from an ad has a campaign.", 400);
      const advert = await advertFor(at.center_id, input.advert);
      Object.assign(set, advert.set);
      p.events = [...(Array.isArray(p.events) ? p.events : []), ["Campaign", advert.words]];
    }
    // A call time is checked against the center's hours and days off here too: the browser's may be minutes old.
    if (typeof set.due_at === "string") {
      const [where] = await getDb().execute(sql`select center_id, owner_id from enquiries.enquiries where id = ${input.id}`) as unknown as Array<{ center_id: string | null; owner_id: string }>;
      const fit = where ? await fitDueTime(where.center_id, where.owner_id, set.due_at, set.due_end, "save") : null;
      if (fit) {
        if (set.cycle_at === set.due_at) set.cycle_at = fit.due_at;
        set.due_at = fit.due_at; set.due_end = fit.due_end;
        p.events = [...(Array.isArray(p.events) ? p.events : []), ["Call moved", fit.why]];
      }
    }
    p.set = set;
    // A sale also records what was bought, where, into the customer list; reopening takes it out. Both in the same
    // transaction as the enquiry's own change, so the two never disagree.
    if (typeof set.status === "string") {
      const sale = set.status === "WON" ? await prepareSale(user, input.sale as Sale | undefined) : null;
      delete p.sale;
      return getDb().transaction(async tx => {
        const result = await run<{ version?: number }>(fn, p, tx);
        if (result?.version) {
          if (sale) await recordEnquirySale(tx, user, sale, input.id as string, set.won_value as number);
          else await removeEnquirySale(tx, input.id as string);
        }
        return result as T;
      });
    }
  }

  return run<T>(fn, p);
}

/** For the server's own scheduled and shop-fed jobs (cron, order hooks). Never call this with a person's request. */
export async function runEnquiriesJob<T = unknown>(fn: string, input: Payload = {}): Promise<T> {
  if (!jobCalls.has(fn)) throw new Error(`${fn} is not an enquiries job.`);
  return run<T>(fn, input);
}
