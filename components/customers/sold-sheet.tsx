"use client";
import { useEffect, useState } from "react";
import { CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet } from "@/components/ui/sheet";
import { CategoryTiles } from "@/components/customers/customers-screen";
import { loadSalePreview, tierFor } from "@/components/customers/shared";
import { categoriesOf, field, rupees, useOrg } from "@/components/org/shared";
import { AdvertPicker, advertInput, noAdvert, useAdverts } from "@/components/enquiries/advert-picker";
import { enquiryNo, type Enquiry } from "@/components/enquiries/shared";

type Save = (set: Record<string, unknown>, events: Array<[string, string?]>, extra?: Record<string, unknown>, done?: string) => Promise<boolean>;

/**
 * Create sale (call queue design option A): one screen. What they bought (category tiles, several at once), how much
 * they spent, and what they have spent at this center in the last 12 months with the value tier this sale puts them in.
 * That last figure is fetched once when the window opens (and again only if the center is changed).
 */
export function SoldSheet({ e, busy, onClose, save }: { e: Pick<Enquiry, "id" | "no" | "categories" | "qualified_at" | "center_id" | "source" | "ad_campaign_id">; busy: boolean; onClose: () => void; save: Save }) {
  const org = useOrg();
  const centers = org?.centers.filter(c => c.active !== false) ?? [];
  const [centerId, setCenterId] = useState("");
  // The enquiry's own center first, when this person can record sales there.
  const center = centerId || centers.find(c => c.id === e.center_id)?.id || centers[0]?.id || "";
  // Categories belong to each center: those of the chosen center.
  const categories = org ? categoriesOf(org, center).filter(c => c.active) : [];
  const [chosen, setChosen] = useState<string[] | null>(null);
  const [amount, setAmount] = useState("");
  // An enquiry from an ad with no campaign yet: asked here once more, as its sale is what the campaign's ROAS counts.
  const ask = e.source === "AD" && !e.ad_campaign_id && Boolean(e.center_id);
  const adverts = useAdverts(e.center_id ?? "", ask); const [advert, setAdvert] = useState(noAdvert);
  const [problem, setProblem] = useState<{ on: "categories" | "amount"; text: string } | null>(null);
  const [preview, setPreview] = useState<{ center: string; spend: number; tiers: Array<{ label: string; minValue: number }> } | null>(null);

  // The enquiry's own categories start ticked, where they match the list.
  const picked = chosen ?? categories.filter(c => e.categories.some(n => n.toLowerCase() === c.name.toLowerCase())).map(c => c.id);
  useEffect(() => {
    if (!center) return;
    let live = true;
    loadSalePreview(center, e.id).then(next => { if (live) setPreview({ center, ...next }); }, () => { if (live) setPreview(null); });
    return () => { live = false; };
  }, [center, e.id]);

  const value = Number(amount.replace(/[,\s₹]/g, ""));
  const valid = Number.isInteger(value) && value > 0;
  const known = preview?.center === center ? preview : null;
  const after = known && valid ? tierFor(known.tiers, known.spend + value) : undefined;
  const before = known ? tierFor(known.tiers, known.spend) : undefined;

  const notReady = org && (!categories.length || !centers.length);
  return <Sheet title={`Create sale · ${enquiryNo(e.no)}`} onClose={onClose} className="sm:max-w-lg">
    {!org && <div className="h-40 animate-pulse rounded-xl bg-slate-100" />}
    {notReady && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{!centers.length ? "You aren't at a center yet, so a sale can't be recorded. Ask an administrator to add you to one." : "There are no categories yet. An administrator adds them in Setup."}</p>}
    {org && !notReady && <form noValidate className="space-y-5" onSubmit={async event => {
      event.preventDefault();
      if (!picked.length) { setProblem({ on: "categories", text: "Choose at least one category." }); return; }
      if (!valid) { setProblem({ on: "amount", text: "Enter the amount in whole rupees, like 1499." }); return; }
      const names = categories.filter(c => picked.includes(c.id)).map(c => c.name).join(", ");
      const closed = { status: "WON", closed_at: new Date().toISOString(), due_at: null, due_end: null, review: false, ask_loss: false };
      await save({ ...closed, won_value: value, qualified_at: e.qualified_at ?? new Date().toISOString() }, [["Won", `${rupees(value)} · ${names}`]], { sale: { centerId: center, categories: picked }, ...(advertInput(advert).campaignId ? { advert: advertInput(advert) } : {}) }, "Sale saved");
    }}>
      {centers.length > 1 && <label className="grid gap-1.5 text-sm font-medium">Center
        <select value={center} onChange={event => { setCenterId(event.target.value); setChosen(null); setProblem(null); }} className="h-11 rounded-md border border-input bg-surface px-3 text-base sm:text-sm">
          {centers.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}
      <fieldset>
        <legend className="mb-2 text-sm font-medium">What did they buy? <span className="font-normal text-slate-500">Choose one or more</span></legend>
        <CategoryTiles categories={categories} chosen={picked} onChange={ids => { setChosen(ids); setProblem(null); }} />
        {problem?.on === "categories" && <p role="alert" className="mt-2 text-sm text-rose-700">{problem.text}</p>}
      </fieldset>
      <label className="grid gap-1.5 text-sm font-medium">How much did they spend? (₹)
        <Input inputMode="numeric" value={amount} onChange={event => { setAmount(event.target.value); setProblem(null); }} placeholder="1499" className={field} aria-invalid={problem?.on === "amount"} />
        {problem?.on === "amount" && <span role="alert" className="text-sm font-normal text-rose-700">{problem.text}</span>}
      </label>
      {ask && <AdvertPicker list={adverts} value={advert} onChange={setAdvert} optional />}
      <div aria-live="polite" className="rounded-xl bg-brand-softer p-3 text-sm">
        {!known ? <span className="text-slate-500">Looking up what they&apos;ve spent here…</span>
          : after ? <span><CheckCircle2 className="mr-1 inline size-4 text-emerald-700" aria-hidden /><b>{after.label}</b>{before && before.label !== after.label ? ` (up from ${before.label})` : ""} · {rupees(known.spend + value)} spent here in the last 12 months</span>
          : valid ? <span className="text-slate-700">{rupees(known.spend + value)} spent here in the last 12 months{known.tiers.length ? "" : ". This center has no value tiers yet"}.</span>
          : <span className="text-slate-600">{known.spend ? `Already spent ${rupees(known.spend)} here in the last 12 months.` : "First purchase at this center."}{known.tiers.length ? " Enter the amount to see their tier." : ""}</span>}
      </div>
      <Button type="submit" disabled={busy} className="h-12 w-full rounded-xl text-[15px] font-semibold">{busy ? "Saving…" : "Save sale"}</Button>
    </form>}
  </Sheet>;
}
