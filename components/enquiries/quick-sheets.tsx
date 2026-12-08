"use client";
import { useCallback, useEffect, useState } from "react";
import { ArrowRight, CheckCircle2, PhoneCall } from "lucide-react";
import { Button } from "@/components/ui/button";
import { openOutcome } from "@/components/enquiries/pending-call";
import { toast } from "sonner";
import { Sheet } from "@/components/ui/sheet";
import { SoldSheet } from "@/components/customers/sold-sheet";
import { StageBar } from "@/components/enquiries/stage-bar";
import { enq, enquiryNo, labels, type Enquiry, type Label, type SaveResult } from "@/components/enquiries/shared";
import { cn } from "@/lib/utils";

export type QuickMode = "sale" | "stage";

/**
 * Call queue design option A: Create sale and the stage picker, opened straight from a queue card. The enquiry itself
 * (with its version, so a colleague's newer change is never overwritten) is fetched only when one of these opens.
 */
export function QuickSheet({ id, no, mode, onMode, onClose, onSaved, onOpen }: { id: string; no: number; mode: QuickMode; onMode: (mode: QuickMode) => void; onClose: () => void; onSaved: () => void; onOpen: () => void }) {
  const [e, setE] = useState<Enquiry | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => enq<Enquiry | null>("enq_get", { id }).then(found => {
    if (!found) setError("This enquiry isn't yours, or it no longer exists.");
    else if (found.status !== "OPEN") setError("This enquiry is already closed.");
    else { setE(found); setError(""); }
  }, loadError => setError(loadError instanceof Error ? loadError.message : "Couldn't load this enquiry.")), [id]);
  useEffect(() => { void load(); }, [load]);

  async function save(set: Record<string, unknown>, events: Array<[string, string?]>, extra: Record<string, unknown> = {}, done?: string) {
    if (!e || busy) return false;
    setBusy(true);
    try {
      const result = await enq<SaveResult>("enq_save", { id: e.id, version: e.version, set, events, ...extra });
      if (result.conflict) { toast.error("Someone else changed this enquiry just now. It's been reloaded: check it and try again."); setE(null); await load(); return false; }
      if (done) toast.success(`${enquiryNo(e.no)}: ${done.toLowerCase()}`);
      onSaved(); onClose(); return true;
    } catch (saveError) { toast.error(saveError instanceof Error ? saveError.message : "Couldn't save."); return false; }
    finally { setBusy(false); }
  }

  if (!e) return <Sheet title={mode === "sale" ? `Create sale · ${enquiryNo(no)}` : `Stage · ${enquiryNo(no)}`} onClose={onClose}>
    {error ? <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</p>
      : <div aria-busy="true" className="h-48 animate-pulse rounded-xl bg-slate-100" />}
  </Sheet>;
  if (mode === "sale") return <SoldSheet e={e} busy={busy} onClose={onClose} save={save} />;
  return <StageSheet e={e} busy={busy} save={save} onSale={() => onMode("sale")} onOpen={onOpen} onClose={onClose} />;
}

type Save = (set: Record<string, unknown>, events: Array<[string, string?]>, extra?: Record<string, unknown>, done?: string) => Promise<boolean>;
/**
 * Where the enquiry stands, and how to move it on. A label comes from a connected call, so choosing one opens Update
 * call outcome with it chosen (a note is asked for there); Sold opens Create sale.
 */
function StageSheet({ e, onSale, onOpen, onClose }: { e: Enquiry; busy: boolean; save: Save; onSale: () => void; onOpen: () => void; onClose: () => void }) {
  const outcome = (label?: Label) => { onClose(); openOutcome({ id: e.id, no: e.no, channel: "call", preset: label ? { label } : undefined }); };
  return <Sheet title={`Stage · ${enquiryNo(e.no)}`} onClose={onClose}>
    <StageBar e={e} variant="path" />
    <p className="mt-2 text-sm text-slate-600">{e.label ? labels[e.label] : "New: no connected call yet"}</p>
    {e.dnc ? <p className="mt-4 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800">This person asked not to be contacted, so no call outcome is recorded.</p>
      : <Button type="button" onClick={() => outcome()} className="mt-4 h-12 w-full rounded-xl text-[15px] font-semibold"><PhoneCall /> Update call outcome</Button>}
    <p className="mt-5 text-sm font-medium">{e.dnc ? "Or record a sale" : "Or mark them after a connected call"}</p>
    <div className="mt-2 grid gap-2">
      {!e.dnc && (["just", "related", "hot"] as Label[]).map(label => {
        const on = e.label === label;
        return <button key={label} type="button" aria-pressed={on} onClick={() => outcome(label)}
          className={cn("flex min-h-12 items-center justify-between gap-3 rounded-xl border px-3.5 py-2 text-left", on ? "border-brand bg-brand-soft" : "hover:bg-brand-softer")}>
          <span className="text-sm font-semibold">{labels[label]}</span>
          {on ? <CheckCircle2 className="size-5 shrink-0 text-brand-text" aria-hidden /> : <ArrowRight className="size-4 shrink-0 text-slate-400" aria-hidden />}
        </button>;
      })}
      <button type="button" onClick={onSale} className="flex min-h-12 items-center justify-between gap-3 rounded-xl bg-emerald-700 px-3.5 py-2 text-left text-white hover:bg-emerald-800">
        <span><span className="block text-sm font-semibold">Sold</span><span className="block text-xs text-white/80">Create sale: category and amount</span></span>
        <ArrowRight className="size-5 shrink-0" aria-hidden />
      </button>
    </div>
    <button type="button" onClick={onOpen} className="mt-4 h-11 w-full rounded-xl text-sm font-medium text-brand-text hover:bg-brand-softer">Open the full enquiry</button>
  </Sheet>;
}
