"use client";
import { useEffect, useState } from "react";
import { ArrowLeft, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet } from "@/components/ui/sheet";
import { CategoryTiles } from "@/components/customers/customers-screen";
import { loadSalePreview, tierFor } from "@/components/customers/shared";
import { categoriesOf, field, rupees, useOrg } from "@/components/org/shared";
import type { Enquiry } from "@/components/enquiries/shared";

type Save = (set: Record<string, unknown>, events: Array<[string, string?]>, extra?: Record<string, unknown>, done?: string) => Promise<boolean>;

/**
 * Design option B: marking an enquiry sold in two steps. Step 1, what they bought (category tiles, several at once);
 * step 2, the amount and center, with the value tier this sale puts the customer in. Back keeps the choices.
 */
export function SoldSheet({ e, busy, onClose, save }: { e: Enquiry; busy: boolean; onClose: () => void; save: Save }) {
  const org = useOrg();
  const centers = org?.centers.filter(c => c.active !== false) ?? [];
  const [step, setStep] = useState<1 | 2>(1);
  const [chosen, setChosen] = useState<string[] | null>(null);
  const [centerId, setCenterId] = useState("");
  // Categories belong to each center: those of the chosen center.
  const categories = org ? categoriesOf(org, centerId || centers[0]?.id).filter(c => c.active) : [];
  const [amount, setAmount] = useState("");
  const [problem, setProblem] = useState("");
  const [preview, setPreview] = useState<{ center: string; spend: number; tiers: Array<{ label: string; minValue: number }> } | null>(null);

  // The enquiry's own categories start ticked, where they match the list.
  const picked = chosen ?? categories.filter(c => e.categories.some(n => n.toLowerCase() === c.name.toLowerCase())).map(c => c.id);
  const center = centerId || centers[0]?.id || "";
  useEffect(() => {
    if (step !== 2 || !center) return;
    let live = true;
    loadSalePreview(center, e.id).then(next => { if (live) setPreview({ center, ...next }); }, () => { if (live) setPreview(null); });
    return () => { live = false; };
  }, [step, center, e.id]);

  const value = Number(amount.replace(/[,\s₹]/g, ""));
  const known = preview?.center === center ? preview : null;
  const after = known && Number.isInteger(value) && value > 0 ? tierFor(known.tiers, known.spend + value) : undefined;
  const before = known ? tierFor(known.tiers, known.spend) : undefined;

  const notReady = org && (!categories.length || !centers.length);
  return <Sheet title={step === 1 ? "Sold · step 1 of 2" : "Sold · step 2 of 2"} onClose={onClose}>
    {!org && <div className="h-40 animate-pulse rounded-xl bg-slate-100" />}
    {notReady && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{!centers.length ? "You aren't at a center yet, so a sale can't be recorded. Ask an administrator to add you to one." : "There are no categories yet. An administrator adds them in Setup."}</p>}
    {org && !notReady && step === 1 && <div className="space-y-4">
      <p className="text-sm font-medium">What did they buy?</p>
      <CategoryTiles categories={categories} chosen={picked} onChange={ids => { setChosen(ids); setProblem(""); }} />
      {problem && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">{problem}</p>}
      <Button className="h-11 w-full rounded-xl text-[15px] font-semibold" onClick={() => { if (!picked.length) { setProblem("Choose at least one."); return; } setStep(2); }}>Next</Button>
    </div>}
    {org && !notReady && step === 2 && <form className="space-y-4" onSubmit={async event => {
      event.preventDefault();
      if (!Number.isInteger(value) || value <= 0) { setProblem("Enter the amount in whole rupees, like 1499."); return; }
      const names = categories.filter(c => picked.includes(c.id)).map(c => c.name).join(", ");
      const closed = { status: "WON", closed_at: new Date().toISOString(), due_at: null, due_end: null, review: false, ask_loss: false };
      await save({ ...closed, won_value: value, qualified_at: e.qualified_at ?? new Date().toISOString() }, [["Won", `${rupees(value)} · ${names}`]], { sale: { centerId: center, categories: picked } }, "Marked as sold");
    }}>
      <p className="text-sm text-slate-600">Bought: <span className="font-medium text-slate-900">{categories.filter(c => picked.includes(c.id)).map(c => c.name).join(", ")}</span></p>
      <label className="grid gap-1.5 text-sm font-medium">Sale amount (₹)
        <Input inputMode="numeric" autoFocus value={amount} onChange={event => { setAmount(event.target.value); setProblem(""); }} placeholder="1499" className={field} aria-invalid={Boolean(problem)} /></label>
      {centers.length > 1 && <label className="grid gap-1.5 text-sm font-medium">Center
        <select value={center} onChange={event => setCenterId(event.target.value)} className="h-11 rounded-md border border-input bg-surface px-3 text-base sm:text-sm">
          {centers.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}
      <div aria-live="polite" className="rounded-xl bg-brand-softer p-3 text-sm">
        {!known ? <span className="text-slate-500">Working out their tier…</span>
          : !known.tiers.length ? <span className="text-slate-600">This center has no value tiers yet, so the sale is recorded without one.</span>
          : after ? <span><CheckCircle2 className="mr-1 inline size-4 text-emerald-700" aria-hidden /><b>{after.label}</b>{before && before.label !== after.label ? ` (up from ${before.label})` : ""} · {rupees(known.spend + value)} in the last 12 months</span>
          : <span className="text-slate-600">{known.spend ? `Already spent ${rupees(known.spend)} here in the last 12 months.` : "First purchase at this center."} Enter the amount to see their tier.</span>}
      </div>
      {problem && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">{problem}</p>}
      <div className="flex gap-2">
        <Button variant="outline" className="h-11 rounded-xl" onClick={() => setStep(1)}><ArrowLeft />Back</Button>
        <Button type="submit" disabled={busy} className="h-11 flex-1 rounded-xl text-[15px] font-semibold">{busy ? "Saving…" : "Mark as sold"}</Button>
      </div>
    </form>}
  </Sheet>;
}

