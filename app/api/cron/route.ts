import { timingSafeEqual } from "node:crypto";
import { getDb } from "@/db";
import { purgeExpiredSignIns } from "@/lib/login-server";
import { refreshSpend } from "@/lib/customers";
import { metaDaily } from "@/lib/meta-ads";
import { refreshAdvertNames } from "@/lib/meta-adverts";
import { syncMetaLists } from "@/lib/meta-lists";
import { purgeDeleted } from "@/lib/org";

// Vercel Cron (vercel.json) calls this once a day with "Authorization: Bearer <CRON_SECRET>". Add later jobs here.
const sameText = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET ?? "";
  const bearer = request.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
  if (!secret || !sameText(secret, bearer)) return Response.json({ error: "Forbidden" }, { status: 403 });
  const result: Record<string, unknown> = {};
  let ok = true;
  try { result.signIns = await purgeExpiredSignIns(getDb()); }
  catch { ok = false; console.error("Scheduled sign-in clean-up failed"); result.signIns = { error: "failed" }; }
  // Centers deleted more than 30 days ago: no longer restorable, their staff links and logo go.
  try { result.deleted = await purgeDeleted(); }
  catch { ok = false; console.error("Scheduled clean-up of deleted centers failed"); result.deleted = { error: "failed" }; }
  // Spend over the last 12 months at each center falls as old purchases age out (sales.center_customers).
  try { result.spend = await refreshSpend(); }
  catch { ok = false; console.error("Scheduled spend refresh failed"); result.spend = { error: "failed" }; }
  // Value-tier customer lists in Meta: spend moves people between tiers, and old purchases drop out after 12 months.
  try { result.metaLists = await syncMetaLists(); }
  catch { ok = false; console.error("Scheduled Meta list update failed"); result.metaLists = { error: "failed" }; }
  // Meta Ads: advert sales still waiting, customer audiences that are due, Lookalikes still to be made.
  try { result.metaAds = await metaDaily(); }
  catch { ok = false; console.error("Scheduled Meta Ads run failed"); result.metaAds = { error: "failed" }; }
  // The campaign names staff choose from when an enquiry came from an ad.
  try { result.advertNames = await refreshAdvertNames(); }
  catch { ok = false; console.error("Scheduled campaign name update failed"); result.advertNames = { error: "failed" }; }
  return Response.json(result, { status: ok ? 200 : 500 });
}
