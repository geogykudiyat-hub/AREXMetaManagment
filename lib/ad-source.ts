import { sql } from "drizzle-orm";
import { getDb } from "@/db";
import { enquiryCenter } from "@/lib/org";
import { AppError, type SignedInUser } from "@/lib/session";

/**
 * Which campaign, and which ad when known, an Ad enquiry came from (docs/plan-real-roas.md). Staff choose from the
 * campaigns of the center's own ad account; sales of those enquiries are what By Advert works the real ROAS out from.
 * Everyone who may add an enquiry at a center gets names and ids only: no spend, results, account number or budget.
 */

const rows = async <T>(query: ReturnType<typeof sql>) => (await getDb().execute(query)) as unknown as T[];

/** [id, name, running, [ad set name, [ad id, ad name][]][]] */
export type AdvertChoice = [id: string, name: string, running: boolean, sets: Array<[name: string, ads: Array<[id: string, name: string]>]>];

/** The campaigns to choose from: running, or spent in the last 30 days. Those this center chose most come first. */
export async function advertChoices(user: SignedInUser, asked: unknown): Promise<{ campaigns: AdvertChoice[] }> {
  const centerId = await enquiryCenter(user, asked);
  if (!centerId) return { campaigns: [] };
  const found = await rows<{ c: string; campaign: string; running: boolean; set_name: string | null; ads: Array<[string, string]> | null }>(sql`
    with store as (select store_id from meta_ads.center_accounts where center_id = ${centerId}),
    spent as (select distinct d.campaign_id, d.ad_id from meta_ads.ad_days d join store using (store_id) where d.day >= current_date - 31 and d.spend > 0),
    used as (select ad_campaign_id id, count(*) n from enquiries.enquiries where center_id = ${centerId} and ad_campaign_id is not null and created_at >= now() - interval '30 days' group by 1),
    chosen as (select i.store_id, i.id, i.name, i.status = 'ACTIVE' running, coalesce(u.n, 0) n from meta_ads.ad_items i join store using (store_id) left join used u on u.id = i.id
      where i.kind = 'campaign' and i.name <> '' and (i.status = 'ACTIVE' or i.id in (select campaign_id from spent)) order by i.status = 'ACTIVE' desc, n desc, i.name limit 60)
    select c.id c, c.name campaign, c.running, s.name set_name, jsonb_agg(jsonb_build_array(a.id, a.name) order by a.name) filter (where a.id is not null) ads
    from chosen c
    left join meta_ads.ad_items s on s.store_id = c.store_id and s.kind = 'adset' and s.parent_id = c.id
      and exists (select 1 from meta_ads.ad_items x where x.store_id = s.store_id and x.kind = 'ad' and x.parent_id = s.id and x.name <> '' and (x.status = 'ACTIVE' or x.id in (select ad_id from spent)))
    left join meta_ads.ad_items a on a.store_id = s.store_id and a.kind = 'ad' and a.parent_id = s.id and a.name <> '' and (a.status = 'ACTIVE' or a.id in (select ad_id from spent))
    group by c.id, c.name, c.running, c.n, s.id, s.name order by c.running desc, c.n desc, c.name, c.id, s.name`);
  const campaigns = new Map<string, AdvertChoice>();
  for (const r of found) {
    const c = campaigns.get(r.c) ?? [r.c, r.campaign, r.running, []];
    if (r.ads) c[3].push([r.set_name || "Ad set", r.ads]);
    campaigns.set(r.c, c);
  }
  return { campaigns: [...campaigns.values()] };
}

type Chosen = { ad_campaign_id: string | null; ad_campaign_name: string | null; ad_id: string | null; ad_name: string | null };
/** The columns only advertFor fills in: whatever a browser sends in them is thrown away (lib/enquiries.ts). */
export const advertColumns = ["ad_campaign_id", "ad_campaign_name", "ad_id", "ad_name"] as const;

/**
 * What the browser chose, checked: the campaign must be in the center's own ad account and the ad in that campaign. The
 * names come from our own tables, never from the browser. Null for "Not sure".
 */
export async function advertFor(centerId: string, asked: unknown): Promise<{ set: Chosen; words: string }> {
  const input = (asked ?? {}) as { campaignId?: unknown; adId?: unknown };
  const id = (value: unknown) => value === null || value === undefined || value === "" ? null : typeof value === "string" && /^\d{1,30}$/.test(value) ? value : undefined;
  const campaignId = id(input.campaignId), adId = id(input.adId);
  if (campaignId === undefined || adId === undefined || (adId && !campaignId)) throw new AppError("Choose the campaign again.", 400);
  if (!campaignId) return { set: { ad_campaign_id: null, ad_campaign_name: null, ad_id: null, ad_name: null }, words: "Not sure" };
  const [found] = await rows<{ campaign: string; ad: string | null }>(sql`
    select c.name campaign, (select a.name from meta_ads.ad_items a join meta_ads.ad_items s on s.store_id = a.store_id and s.id = a.parent_id
      where a.store_id = c.store_id and a.kind = 'ad' and a.id = ${adId} and s.parent_id = c.id) ad
    from meta_ads.ad_items c join meta_ads.center_accounts l on l.store_id = c.store_id
    where l.center_id = ${centerId} and c.kind = 'campaign' and c.id = ${campaignId}`);
  if (!found || (adId && found.ad === null)) throw new AppError("This campaign or ad isn't in this center's ad account any more. Choose again.", 400);
  return { set: { ad_campaign_id: campaignId, ad_campaign_name: found.campaign, ad_id: adId, ad_name: found.ad }, words: [found.campaign, found.ad].filter(Boolean).join(" › ") };
}
