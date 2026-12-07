import { after } from "next/server";
import { z } from "zod";
import { kickSender, metaAdverts, metaAudience, metaCenters, metaChange, metaFlow, metaReport, metaResult, metaSettings } from "@/lib/meta-ads";
import { apiError, userFor } from "@/lib/session";

// Meta Ads' one door. Who may see and change what is decided in lib/meta-ads.ts from the signed-in person:
// administrators everything, managers Flow, Report and By Advert for their own centers, sales staff nothing.
// The saved Meta key never comes back out of it.
const noStore = { headers: { "Cache-Control": "no-store" } };
const centerId = z.string().uuid();
const days = z.coerce.number().pipe(z.union([z.literal(7), z.literal(30), z.literal(90)])).default(30);

const view = z.discriminatedUnion("view", [
  z.object({ view: z.literal("centers") }),
  z.object({ view: z.literal("flow"), center: centerId }),
  z.object({ view: z.literal("report"), center: centerId, days, filter: z.enum(["all", "attention", "waiting", "sent"]).default("all"), q: z.string().max(30).optional(), offset: z.coerce.number().int().min(0).max(100_000).default(0) }),
  z.object({ view: z.literal("result"), center: centerId, id: z.string().uuid() }),
  z.object({ view: z.literal("adverts"), center: centerId, days, refresh: z.enum(["1"]).optional() }),
  z.object({ view: z.literal("audience"), center: centerId }),
  z.object({ view: z.literal("settings"), center: centerId }),
]);

const change = z.discriminatedUnion("action", [
  z.object({ action: z.literal("link"), centerId, storeId: z.string().min(1).max(60).optional(), name: z.string().trim().max(80).optional() }),
  z.object({ action: z.literal("unlink"), centerId }),
  z.object({ action: z.literal("connection"), centerId, name: z.string().max(80), ad_account_id: z.string().max(40), offline_dataset_id: z.string().max(40), key: z.string().max(1000).optional() }),
  z.object({ action: z.literal("forget_key"), centerId }),
  z.object({ action: z.literal("send"), centerId, on: z.boolean() }),
  z.object({ action: z.literal("audience"), centerId, on: z.boolean(), who: z.enum(["ALL", "ADS"]), name: z.string().max(80) }),
  z.object({ action: z.literal("audience_update"), centerId }),
  z.object({ action: z.literal("check"), centerId }),
  z.object({ action: z.literal("test"), centerId, code: z.string().max(40) }),
  z.object({ action: z.literal("send_again"), centerId, id: z.string().uuid() }),
]);

export async function GET(req: Request) {
  try {
    const user = await userFor(req);
    const q = view.parse(Object.fromEntries(new URL(req.url).searchParams));
    switch (q.view) {
      case "centers": return Response.json(await metaCenters(user), noStore);
      case "flow": {
        const flow = await metaFlow(user, q.center);
        // Opening the page gives a quiet sender a turn (at most every 5 minutes), after the answer has gone.
        if (flow.quiet) after(() => kickSender());
        return Response.json(flow, noStore);
      }
      case "report": return Response.json(await metaReport(user, { centerId: q.center, days: q.days, filter: q.filter, q: q.q, offset: q.offset }), noStore);
      case "result": return Response.json(await metaResult(user, q.center, q.id), noStore);
      case "adverts": return Response.json(await metaAdverts(user, q.center, q.days, q.refresh === "1"), noStore);
      case "audience": return Response.json(await metaAudience(user, q.center), noStore);
      case "settings": return Response.json(await metaSettings(user, q.center), noStore);
    }
  } catch (e) { return apiError(e); }
}

export async function POST(req: Request) {
  try {
    const user = await userFor(req);
    const done = await metaChange(user, change.parse(await req.json()));
    if (done.kick) after(() => kickSender());
    return Response.json({ result: done.result ?? null }, noStore);
  } catch (e) { return apiError(e); }
}
