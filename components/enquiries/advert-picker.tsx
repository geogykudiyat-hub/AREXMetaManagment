"use client";
import { useEffect, useState } from "react";
import { enq } from "@/components/enquiries/shared";
import type { AdvertChoice } from "@/lib/ad-source";

/**
 * Which campaign an Ad enquiry came from, and which ad when they know it (docs/plan-real-roas.md, design A: dropdowns).
 * The list is asked for only when it is needed and kept for 10 minutes per center. With no ad account, or if it can't be
 * loaded, the question is left out: it never stops an enquiry or a sale being saved.
 */

/** campaign: "" not chosen yet, "none" for Not sure, or its id. ad: "" when not known. */
export type Advert = { campaign: string; ad: string };
export const noAdvert: Advert = { campaign: "", ad: "" };
/** As the server expects it. */
export const advertInput = (a: Advert) => ({ campaignId: a.campaign && a.campaign !== "none" ? a.campaign : null, adId: a.ad || null });

const keepMs = 10 * 60_000, kept = new Map<string, { at: number; list: Promise<AdvertChoice[]> }>();
function choices(center: string) {
  const had = kept.get(center);
  if (had && Date.now() - had.at < keepMs) return had.list;
  const list = enq<{ campaigns: AdvertChoice[] }>("enq_adverts", { center }).then(r => r.campaigns);
  kept.set(center, { at: Date.now(), list });
  // An empty list may only mean the names are being read for the first time: asked again next time.
  list.then(found => { if (!found.length) kept.delete(center); }, () => kept.delete(center));
  return list;
}

/** The center's campaigns: null while loading, [] when there are none to choose from. */
export function useAdverts(center: string, on: boolean) {
  const [found, setFound] = useState<{ center: string; list: AdvertChoice[] } | null>(null);
  useEffect(() => {
    if (!on || !center) return;
    let live = true;
    choices(center).then(list => { if (live) setFound({ center, list }); }, () => { if (live) setFound({ center, list: [] }); });
    return () => { live = false; };
  }, [center, on]);
  return on && center && found?.center === center ? found.list : null;
}

const select = "h-11 w-full min-w-0 rounded-md border border-input bg-surface px-3 text-base sm:text-sm";

/** saved: what is recorded now, kept in the lists even when the campaign ended long ago. */
export function AdvertPicker({ list, value, onChange, optional, problem, saved }: {
  list: AdvertChoice[] | null; value: Advert; onChange: (next: Advert) => void; optional?: boolean; problem?: string; saved?: { campaign: [string, string]; ad?: [string, string] };
}) {
  if (!list) return <div role="status" aria-label="Loading campaigns" className="h-[4.25rem] animate-pulse rounded-md bg-slate-100" />;
  if (!list.length && !saved) return null;
  const campaign = list.find(c => c[0] === value.campaign), sets = campaign?.[3] ?? [];
  const running = list.filter(c => c[2]), ended = list.filter(c => !c[2]), oldAd = saved?.ad && saved.campaign[0] === value.campaign && !sets.some(s => s[1].some(a => a[0] === saved.ad![0])) ? saved.ad : null;
  const option = (c: AdvertChoice) => <option key={c[0]} value={c[0]}>{c[1]}</option>;
  return <div className="space-y-3">
    <label className="grid gap-1.5 text-sm font-medium"><span>Which campaign?{optional && <span className="font-normal text-slate-500"> Optional</span>}</span>
      <select value={value.campaign} aria-invalid={Boolean(problem)} onChange={e => onChange({ campaign: e.target.value, ad: "" })} className={select}>
        <option value="" disabled={!optional}>Choose a campaign</option>
        <option value="none">Not sure</option>
        {saved && !list.some(c => c[0] === saved.campaign[0]) && <option value={saved.campaign[0]}>{saved.campaign[1]}</option>}
        {running.length > 0 && <optgroup label="Running now">{running.map(option)}</optgroup>}
        {ended.length > 0 && <optgroup label="Ended in the last month">{ended.map(option)}</optgroup>}
      </select>
      {problem && <span role="alert" className="font-normal text-rose-700">{problem}</span>}
    </label>
    {(sets.length > 0 || oldAd) && <label className="grid gap-1.5 text-sm font-medium"><span>Which ad? <span className="font-normal text-slate-500">Optional</span></span>
      <select value={value.ad} onChange={e => onChange({ ...value, ad: e.target.value })} className={select}>
        <option value="">Not sure</option>
        {oldAd && <option value={oldAd[0]}>{oldAd[1]}</option>}
        {sets.map(([name, ads], i) => <optgroup key={i} label={name}>{ads.map(([id, text]) => <option key={id} value={id}>{text}</option>)}</optgroup>)}
      </select></label>}
  </div>;
}
