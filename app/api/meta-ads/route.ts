import { after } from "next/server";
import { z } from "zod";
import { kickSender, metaAudience, metaCenters, metaChange, metaFlow, metaReport, metaResult, metaSettings } from "@/lib/meta-ads";
import { createCustomAudience, createMetaAudience, deleteMetaAudience, metaCustomCount, metaAudienceCount, metaAudiences, switchMetaAudience, syncMetaAudiences } from "@/lib/meta-audiences";
import { metaAdverts, setAdvertGoal, setAdvertTax } from "@/lib/meta-adverts";
import { metaLabels } from "@/lib/meta-lists";
import { periods } from "@/lib/meta-rules";
import { apiError, userFor } from "@/lib/session";

// Meta Ads' one door. Who may see and change what is decided in lib/meta-ads.ts from the signed-in person:
// administrators everything, managers Flow, Report and By Advert for their own centers, sales staff nothing.
// The saved Meta key never comes back out of it.
// Reading many days from Meta for the first time can take a while (lib/meta-adverts.ts stops itself after about 20 seconds).
export const maxDuration = 60;
const noStore = { headers: { "Cache-Control": "no-store" } };
const centerId = z.string().uuid();
const day = z.iso.date();
const label = z.enum(Object.keys(metaLabels) as [keyof typeof metaLabels, ...Array<keyof typeof metaLabels>]);
const draft = { center: centerId, label, category: z.string().min(1).max(60).optional(), period: z.coerce.number().int() };
const days = z.coerce.number().pipe(z.union([z.literal(7), z.literal(30), z.literal(90)])).default(30);

const view = z.discriminatedUnion("view", [
  z.object({ view: z.literal("centers") }),
  z.object({ view: z.literal("flow"), center: centerId }),
  z.object({ view: z.literal("report"), center: centerId, days, filter: z.enum(["all", "attention", "waiting", "sent"]).default("all"), q: z.string().max(30).optional(), offset: z.coerce.number().int().min(0).max(100_000).default(0) }),
  z.object({ view: z.literal("result"), center: centerId, id: z.string().uuid() }),
  z.object({ view: z.literal("adverts"), center: centerId, period: z.enum(periods).default("30"), since: day.optional(), until: day.optional(), refresh: z.enum(["1"]).optional() })
    .refine(q => q.period !== "custom" || (q.since && q.until && q.since <= q.until), "Choose a first day and a last day after it."),
  z.object({ view: z.literal("audience"), center: centerId }),
  z.object({ view: z.literal("settings"), center: centerId }),
  z.object({ view: z.literal("audiences"), center: centerId }),
  z.object({ view: z.literal("audience_count"), ...draft }),
  // Sources as one comma-separated parameter: "SPAM,UNREACHABLE".
  z.object({ view: z.literal("custom_count"), center: centerId, sources: z.string().max(2000).default("").transform(v => v.split(",").filter(Boolean)), category: z.string().min(1).max(60).optional(), period: z.coerce.number().int() }),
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
  z.object({ action: z.literal("audience_create"), centerId, label, categoryId: z.string().min(1).max(60).nullable(), days: z.number().int(), name: z.string().max(80), on: z.boolean(), lookalike: z.boolean() }),
  z.object({ action: z.literal("advert_goal"), centerId, campaignId: z.string().regex(/^\d{1,30}$/), goal: z.enum(["purchases", "leads", "chats", "clicks"]).nullable() }),
  z.object({ action: z.literal("advert_tax"), centerId, percent: z.number().min(0).max(50), included: z.boolean(), fromInvoice: z.boolean(), margin: z.number().min(1).max(100).nullable() }),
  z.object({ action: z.literal("audience_switch"), id: z.string().min(1).max(60), on: z.boolean(), lookalike: z.boolean().optional() }),
  z.object({ action: z.literal("audience_delete"), id: z.string().min(1).max(60) }),
  z.object({ action: z.literal("audiences_update"), centerId }),
  z.object({ action: z.literal("custom_create"), centerId, sources: z.array(z.string().max(60)).min(1).max(40), categoryId: z.string().min(1).max(60).nullable(), days: z.number().int(), name: z.string().max(80), on: z.boolean(), label: label.nullable() }),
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
      case "adverts": return Response.json(await metaAdverts(user, q.center, { period: q.period, since: q.since, until: q.until, refresh: q.refresh === "1" }), noStore);
      case "audience": return Response.json(await metaAudience(user, q.center), noStore);
      case "settings": return Response.json(await metaSettings(user, q.center), noStore);
      case "audiences": return Response.json(await metaAudiences(user, q.center), noStore);
      case "custom_count": return Response.json(await metaCustomCount(user, { centerId: q.center, sources: q.sources, categoryId: q.category ?? null, days: q.period }), noStore);
      case "audience_count": return Response.json(await metaAudienceCount(user, { centerId: q.center, label: q.label, categoryId: q.category ?? null, days: q.period }), noStore);
    }
  } catch (e) { return apiError(e); }
}

export async function POST(req: Request) {
  try {
    const user = await userFor(req);
    const input = change.parse(await req.json());
    switch (input.action) {
      case "advert_goal": await setAdvertGoal(user, input); return Response.json({ result: null }, noStore);
      case "advert_tax": await setAdvertTax(user, input); return Response.json({ result: null }, noStore);
      case "audience_create": return Response.json({ result: await createMetaAudience(user, input) }, noStore);
      case "audience_switch": return Response.json({ result: await switchMetaAudience(user, input) }, noStore);
      case "audience_delete": return Response.json({ result: await deleteMetaAudience(user, input.id) }, noStore);
      case "custom_create": return Response.json({ result: await createCustomAudience(user, input) }, noStore);
      case "audiences_update": return Response.json({ result: await syncMetaAudiences(user, input.centerId) }, noStore);
    }
    const done = await metaChange(user, input);
    if (done.kick) after(() => kickSender());
    return Response.json({ result: done.result ?? null }, noStore);
  } catch (e) { return apiError(e); }
}
