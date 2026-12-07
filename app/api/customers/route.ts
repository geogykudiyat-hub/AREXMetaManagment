import { z } from "zod";
import { addWalkIn, customerDetail, listCustomers, setMetaOut, spendAt, uploadCustomers } from "@/lib/customers";
import { callEnquiries } from "@/lib/enquiries";
import { AppError, apiError, userFor } from "@/lib/session";

// The customer list, one customer, the Sold step's tier preview, walk-ins and uploads. What each person may see and
// do is decided in lib/customers.ts from the signed-in user.
const noStore = { headers: { "Cache-Control": "no-store" } };
const id = z.string().uuid();
/** 9876543210, or + and 7 to 15 digits abroad: as lib/enquiries keeps numbers. */
const phone = z.string().trim().regex(/^(\d{10}|\+[1-9]\d{6,14})$/, "Enter a 10-digit mobile number, or an international number starting with +.");
const name = z.string().trim().max(80);
const value = z.number().int("Enter the amount in whole rupees.").positive("Enter the amount in whole rupees.").max(100_000_000);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date like 2026-12-07.").refine(d => !Number.isNaN(Date.parse(d)) && Date.parse(d) <= Date.now() + 86_400_000, "A date is in the future or not real.");

const list = z.object({ center: id, tier: id.optional(), category: id.optional(), q: z.string().max(60).optional(), offset: z.coerce.number().int().min(0).max(100_000).default(0) });
const change = z.discriminatedUnion("action", [
  z.object({ action: z.literal("walk_in"), centerId: id, name, phone, categories: z.array(id).min(1, "Choose what they bought.").max(20), value, date: day.optional() }),
  // The customer is named by id: their phone number never travels in the request.
  z.object({ action: z.literal("meta_out"), centerId: id, customerId: id, on: z.boolean() }),
  z.object({ action: z.literal("upload"), centerId: id, rows: z.array(z.object({ name, phone, categories: z.array(z.string().trim().min(1).max(40)).min(1).max(20), value, date: day })).min(1).max(500) }),
]);

export async function GET(req: Request) {
  try {
    const user = await userFor(req);
    const params = Object.fromEntries(new URL(req.url).searchParams);
    if (params.customer) return Response.json(await customerDetail(user, id.parse(params.center), id.parse(params.customer)), noStore);
    if (params.sale) {
      // The Sold step's preview: the enquiry's number, as this person may see it (members: only their own enquiries).
      const enquiry = await callEnquiries<{ phone?: string } | null>(user, "enq_get", { id: z.string().max(60).parse(params.sale), bare: true });
      if (!enquiry?.phone) throw new AppError("This enquiry isn't yours, or it no longer exists.", 404);
      return Response.json(await spendAt(user, id.parse(params.center), enquiry.phone), noStore);
    }
    const query = list.parse(params);
    return Response.json(await listCustomers(user, { centerId: query.center, tier: query.tier, category: query.category, q: query.q, offset: query.offset }), noStore);
  } catch (e) { return apiError(e); }
}

export async function POST(req: Request) {
  try {
    const user = await userFor(req);
    const input = change.parse(await req.json());
    if (input.action === "meta_out") return Response.json(await setMetaOut(user, input.centerId, input.customerId, input.on), noStore);
    if (input.action === "walk_in") return Response.json(await addWalkIn(user, { ...input, boughtAt: input.date ? `${input.date}T12:00:00+05:30` : undefined }), noStore);
    return Response.json(await uploadCustomers(user, input), noStore);
  } catch (e) { return apiError(e); }
}
