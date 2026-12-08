import { sql } from "drizzle-orm";
import { getDb } from "@/db";
import { moveCalls, type Due } from "@/lib/days-off";
import { accessFor } from "@/lib/org";
import { AppError, type SignedInUser } from "@/lib/session";

/**
 * Transferring enquiries to another center and person (design option C: one enquiry from its page, or several ticked
 * in the call queue). The rules, all decided here from the signed-in person:
 *   * An enquiry only moves between centers of its own institution.
 *   * It goes to a manager or sales person who works at the center it moves to.
 *   * Administrators transfer any enquiry. Managers transfer only enquiries at centers they manage, and only to those
 *     centers. Sales staff can't transfer.
 *   * Only open enquiries move: a sale stays with the center and person who made it.
 */

type Row = Record<string, unknown>;
const rows = async <T = Row>(query: ReturnType<typeof sql>) => (await getDb().execute(query)) as unknown as T[];
/** At most this many enquiries in one transfer (one screen of ticks is far fewer). */
export const transferMax = 200;

export type TransferOptions = {
  institution: string | null;
  /** The centers they may go to, each with the people who work there. */
  centers: Array<{ id: string; name: string; city: string; people: Array<{ id: string; name: string; role: "manager" | "sales"; open: number }> }>;
  /** Where the chosen enquiries are now, and with whom (for "now" marks). */
  fromCenters: string[]; fromOwners: string[];
};

/** The managers' own centers (empty for sales staff), or null for an administrator. */
async function managedCenters(user: SignedInUser) {
  const access = await accessFor(user);
  if (access.admin) return null;
  return [...access.centers].filter(([, role]) => role === "manager").map(([id]) => id);
}

/** Checks who may move these enquiries and works out where they may go. */
async function reach(user: SignedInUser, ids: string[]) {
  if (!ids.length) throw new AppError("Choose at least one enquiry.", 400);
  if (ids.length > transferMax) throw new AppError(`Transfer at most ${transferMax} at a time.`, 400);
  const managed = await managedCenters(user);
  if (managed && !managed.length) throw new AppError("Only administrators and center managers can transfer enquiries.", 403);
  // An enquiry's institution: its center's, or (registered before centers were recorded) its owner's.
  const found = await rows<{ id: string; owner_id: string; center_id: string | null; status: string; institution_id: string | null }>(sql`
    select e.id, e.owner_id, e.center_id, e.status, coalesce(c.institution_id, u.institution_id) institution_id
    from enquiries.enquiries e
    left join org.centers c on c.id = e.center_id
    left join accounts.users u on u.id::text = e.owner_id
    where e.id in ${ids}`);
  if (found.length !== new Set(ids).size) throw new AppError("Some of these enquiries no longer exist. Reload and try again.", 404);
  if (found.some(e => e.status !== "OPEN")) throw new AppError("Only open enquiries can be transferred.", 400);
  if (managed && found.some(e => !e.center_id || !managed.includes(e.center_id))) throw new AppError("You can only transfer enquiries at centers you manage.", 403);
  const institutions = new Set(found.map(e => e.institution_id).filter(Boolean));
  if (institutions.size > 1) throw new AppError("These enquiries belong to different institutions. Transfer each institution's separately.", 400);
  const institutionId = [...institutions][0] as string | undefined;
  // An administrator's enquiry from before centers were recorded has no institution: its first center may be any.
  const centers = await rows<{ id: string; name: string; city: string; institution: string }>(sql`
    select c.id, c.name, c.city, i.name institution from org.centers c join org.institutions i on i.id = c.institution_id
    where c.active and c.deleted_at is null and i.deleted_at is null
      ${institutionId ? sql`and c.institution_id = ${institutionId}` : sql``}
      ${managed ? sql`and c.id in ${managed}` : sql``}
    order by i.name, c.name`);
  return { found, centers, institution: institutionId ? centers[0]?.institution ?? null : null };
}

/** The people who work at these centers: managers and sales staff, with how many open enquiries each has. */
async function peopleAt(centerIds: string[]) {
  if (!centerIds.length) return [];
  return rows<{ center_id: string; id: string; name: string; role: "manager" | "sales"; open: number }>(sql`
    select s.center_id, u.id::text id, u.full_name name, s.role,
      (select count(*)::int from enquiries.enquiries e where e.owner_id = u.id::text and e.status = 'OPEN') open
    from org.staff_centers s join accounts.users u on u.id = s.user_id
    where s.center_id in ${centerIds} and u.active
    order by s.role, u.full_name`);
}

/** Where these enquiries may go, for the transfer sheet. */
export async function transferOptions(user: SignedInUser, ids: string[]): Promise<TransferOptions> {
  const { found, centers, institution } = await reach(user, ids);
  const people = await peopleAt(centers.map(c => c.id));
  return {
    institution,
    centers: centers.map(c => ({ id: c.id, name: c.name, city: c.city, people: people.filter(p => p.center_id === c.id).map(p => ({ id: p.id, name: p.name, role: p.role, open: p.open })) })),
    fromCenters: [...new Set(found.map(e => e.center_id).filter((c): c is string => Boolean(c)))],
    fromOwners: [...new Set(found.map(e => e.owner_id))],
  };
}

/** Moves enquiries to a center and a person there, in one go, each with a line in its history. */
export async function transferEnquiries(user: SignedInUser, input: { ids: string[]; centerId: string; ownerId: string; note?: string }) {
  const { found, centers } = await reach(user, input.ids);
  const center = centers.find(c => c.id === input.centerId);
  if (!center) throw new AppError("You can't transfer to that center.", 403);
  const [person] = (await peopleAt([center.id])).filter(p => p.id === input.ownerId);
  if (!person) throw new AppError("Choose a manager or sales person who works at that center.", 400);
  const me = String(user.id);
  const note = input.note?.trim().slice(0, 300) ?? "";
  const detail = `To ${center.name} · ${person.name}${note ? ` — ${note}` : ""}`;
  const ids = found.map(e => e.id);
  const owners = [...new Set([...found.map(e => e.owner_id), person.id])];
  return getDb().transaction(async tx => {
    // Saved in the old handler's phone as a contact: the new one's phone doesn't have it yet. Alerts start afresh.
    // Numbers count from 1 at each center (0014), so one moving to another center takes that center's next number.
    const moved = (await tx.execute(sql`
      with old as (select id, no, center_id from enquiries.enquiries where id in ${ids} and status = 'OPEN' for update)
      update enquiries.enquiries e set center_id = ${center.id}, owner_id = ${person.id}, assigned_at = now(), assigned_by = ${me},
        no = case when old.center_id is distinct from ${center.id} then enquiries.enq_next_no(${center.id}) else e.no end,
        contact_saved_at = case when e.owner_id = ${person.id} and old.center_id is not distinct from ${center.id} then e.contact_saved_at end,
        alerted = '{}'::jsonb, version = e.version + 1, updated_at = now()
      from old where e.id = old.id
      returning e.id, old.no "oldNo", e.no "newNo", (select name from org.centers where id = old.center_id) "oldCenter"`)) as unknown as Array<{ id: string; oldNo: number; newNo: number; oldCenter: string | null }>;
    if (moved.length !== ids.length) throw new AppError("Some of these enquiries changed meanwhile. Reload and try again.", 409);
    // Moving to another center moves the rows to that center's tables; cleared alerts start afresh, as for any handover.
    await tx.execute(sql`delete from enquiries.alert_dismissals where enquiry_id in ${ids}`);
    await tx.execute(sql`insert into enquiries.enquiry_events (enquiry_id, actor_id, action, detail)
      select id, ${me}, 'Transferred', ${detail} from enquiries.enquiries where id in ${ids}`);
    const renumbered = moved.filter(m => m.oldNo !== m.newNo);
    if (renumbered.length) await tx.execute(sql`insert into enquiries.enquiry_events (enquiry_id, actor_id, action, detail) values ${sql.join(
      renumbered.map(m => sql`(${m.id}, ${me}, 'Number changed', ${`Was ${enquiryNo(m.oldNo)}${m.oldCenter ? ` at ${m.oldCenter}` : ""}, now ${enquiryNo(m.newNo)} at ${center.name}`})`), sql`, `)}`);
    // Staff ids are numbers as text, so a comma list is safe; this reloads every screen that shows them.
    await tx.execute(sql`select enquiries.enq_touch(string_to_array(${owners.join(",")}, ','))`);
    // The new center's hours and days off, and the new person's days away: calls that fall outside them move.
    const due = (await tx.execute(sql`select id, owner_id "ownerId", due_at "dueAt", due_end "dueEnd", (track = 'new' and jsonb_array_length(tries) = 0) fresh from enquiries.enquiries
      where id in ${ids} and due_at is not null`)) as unknown as Due[];
    const replanned = await moveCalls(tx, user.id, center.id, due, `Transferred to ${person.name}`);
    return { moved: moved.length, replanned, center: center.name, person: person.name };
  });
}

/** As the app shows it (components/enquiries/shared.ts enquiryNo). */
const enquiryNo = (no: number) => `ENQ${String(no).padStart(4, "0")}`;

/** For opening one enquiry: whether a manager may see it because it is at a center they manage. */
export async function managerReaches(user: SignedInUser, enquiryId: unknown) {
  if (user.role === "admin" || typeof enquiryId !== "string") return false;
  const managed = await managedCenters(user);
  if (!managed?.length) return false;
  const [row] = await rows(sql`select 1 from enquiries.enquiries where id = ${enquiryId} and center_id in ${managed}`);
  return Boolean(row);
}

/** A manager's own centers, for the call queue's "My centers" (empty for everyone else). */
export const managersCenters = async (user: SignedInUser) => user.role === "admin" ? [] : (await managedCenters(user)) ?? [];
