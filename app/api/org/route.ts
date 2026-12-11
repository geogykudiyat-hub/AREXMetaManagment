import { z } from "zod";
import { centerMeta, setMetaList, syncCenterNow } from "@/lib/meta-lists";
import { centerDetail, orgOverview, orgUpdate } from "@/lib/org";
import { apiError, userFor } from "@/lib/session";
import { countryIsos, storedPhone } from "@/lib/phone";
import { themeKeys } from "@/lib/themes";

// Institution, centers, staff and value tiers. What each person may see and change is decided in lib/org.ts.
const noStore = { headers: { "Cache-Control": "no-store" } };
const text = (max: number) => z.string().trim().max(max);
const name = (what: string, max = 80) => z.string().trim().min(1, `Enter the ${what}.`).max(max);
// Empty, or as lib/phone.ts joinPhone stores it: 10 digits in India, + and the country code elsewhere.
const phone = text(16).refine(v => !v || storedPhone.test(v), "Enter the phone number with its country code.");
const centerId = z.string().uuid();
const userId = z.number().int().positive();
const role = z.enum(["manager", "sales"]);
const institutionId = z.string().uuid();
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date.")
  // A real day: "2026-02-30" parses (it rolls over to 2 March), so the date must come back unchanged.
  .refine(d => !Number.isNaN(Date.parse(d)) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d, "Choose a date.");

// An institution is just its name; everything else is each center's.
const institutionFields = { name: name("institution's name") };
const centerFields = z.object({
  name: name("center's name"), code: z.string().trim().regex(/^[A-Za-z0-9]{2,8}$/, "Use 2 to 8 letters or digits for the code."), city: text(60), address: text(300), phone, country: z.enum(countryIsos).default("IN"),
  gstNo: text(20).regex(/^[A-Za-z0-9]*$/, "Enter the GST number with letters and digits only.").transform(v => v.toUpperCase()),
});
// Base64 of a picture already shrunk in the browser; checked again on the server (size and real type).
const logo = z.string().max(90_000).regex(/^[A-Za-z0-9+/]+=*$/, "That picture couldn't be read.").nullable();
const person = { name: name("person's name"), email: z.string().trim().toLowerCase().email("Enter a valid e-mail.").max(120), phone };
const newCenter = {
  center: centerFields, logo,
  categories: z.array(name("category's name", 40)).min(1, "Add at least one category.").max(100),
  manager: z.object(person),
};

const change = z.discriminatedUnion("action", [
  z.object({ action: z.literal("institution"), id: institutionId, ...institutionFields }),
  // The whole setup at once: institution, first center (logo, categories) and its manager.
  z.object({ action: z.literal("institution_setup"), institution: z.object(institutionFields), ...newCenter }),
  z.object({ action: z.literal("center_setup"), institutionId, ...newCenter }),
  z.object({ action: z.literal("logo"), centerId, data: logo }),
  z.object({ action: z.literal("theme"), centerId, theme: z.enum(themeKeys) }),
  z.object({ action: z.literal("categories"), centerId, items: z.array(z.object({ id: z.string().uuid().optional(), name: name("category's name", 40), active: z.boolean() })).max(100) }),
  z.object({ action: z.literal("call_hours"), centerId, days: z.array(z.number().int().min(0).max(6)).min(1, "Choose at least one day for calls.").max(7),
    windows: z.array(z.object({ name: name("part of the day's name", 20), from: z.number().int().min(0).max(1440), to: z.number().int().min(0).max(1440) })).min(1).max(6) }),
  z.object({ action: z.literal("day_off_add"), centerId, userId: userId.nullable(), from: isoDate, to: isoDate, reason: text(60) }),
  z.object({ action: z.literal("day_off_remove"), centerId, id: z.string().uuid() }),
  centerFields.extend({ action: z.literal("center"), id: centerId, active: z.boolean() }),
  z.object({ action: z.literal("delete"), kind: z.enum(["center", "institution"]), id: z.string().uuid(), confirm: z.string().max(120) }),
  z.object({ action: z.literal("restore"), kind: z.enum(["center", "institution"]), id: z.string().uuid() }),
  z.object({ action: z.literal("tiers"), centerId, tiers: z.array(z.object({ id: z.string().uuid().optional(), label: name("tier's name", 30), minValue: z.number().int("Use whole rupees.").min(0).max(100_000_000) })).min(1, "Add at least one tier.").max(10) }),
  z.object({ action: z.literal("staff_add"), centerId, ...person, role }),
  z.object({ action: z.literal("staff_role"), centerId, userId, role }),
  z.object({ action: z.literal("staff_remove"), centerId, userId }),
  z.object({ action: z.literal("staff_reset"), centerId, userId }),
  z.object({ action: z.literal("staff_active"), centerId, userId, active: z.boolean() }),
  z.object({ action: z.literal("meta_list"), centerId, kind: z.enum(["TIER", "VALUE"]), tierId: z.string().uuid().optional(), on: z.boolean() }),
  z.object({ action: z.literal("meta_sync"), centerId }),
]);

export async function GET(req: Request) {
  try {
    const user = await userFor(req);
    const center = new URL(req.url).searchParams.get("center");
    if (center !== null) {
      const detail = await centerDetail(user, centerId.parse(center)); // checks this person manages the center
      return Response.json({ detail: { ...detail, meta: await centerMeta(detail.center.id, detail.canManageManagers) } }, noStore);
    }
    return Response.json({ org: await orgOverview(user) }, noStore);
  } catch (e) { return apiError(e); }
}

export async function POST(req: Request) {
  try {
    const user = await userFor(req);
    const input = change.parse(await req.json());
    // Meta lists are for administrators (checked in lib/meta-lists.ts).
    if (input.action === "meta_list") return Response.json(await setMetaList(user, input), noStore);
    if (input.action === "meta_sync") return Response.json(await syncCenterNow(user, input.centerId), noStore);
    return Response.json(await orgUpdate(user, input), noStore);
  } catch (e) { return apiError(e); }
}
