import { after } from "next/server";
import { z } from "zod";
import { callEnquiries } from "@/lib/enquiries";
import { kickSender } from "@/lib/meta-ads";
import { refreshAdvertNames } from "@/lib/meta-adverts";
import { apiError, userFor } from "@/lib/session";

// The screens' one door to the enquiries functions. Which function a person may call, and what they see, is decided in
// lib/enquiries.ts from the signed-in user, never from what the browser sends.
const request = z.object({ fn: z.string().regex(/^enq_[a-z_]+$/), input: z.record(z.string(), z.unknown()).default({}) });

export async function POST(req: Request) {
  try {
    const user = await userFor(req);
    const { fn, input } = request.parse(await req.json());
    const result = await callEnquiries(user, fn, input);
    // A sale from an advert goes to Meta straight away, after the answer has gone (the save doesn't wait).
    if (fn === "enq_save" && input.sale) after(() => kickSender());
    // Campaign names over a day old are read from Meta again, after this answer. Only a center that was just allowed.
    if (fn === "enq_adverts" && typeof input.center === "string") { const center = input.center; after(() => refreshAdvertNames(center).catch(() => console.error("Reading campaign names failed"))); }
    return Response.json({ result: result ?? null }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) { return apiError(e); }
}
