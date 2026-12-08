"use client";
import { useEffect, useState } from "react";
import { ArrowLeft, Check, ChevronRight, MapPin } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { enq, enquiryNo } from "@/components/enquiries/shared";
import { cn } from "@/lib/utils";

/** What lib/enquiry-transfer.ts transferOptions answers. */
type Options = {
  institution: string | null;
  centers: Array<{ id: string; name: string; city: string; people: Array<{ id: string; name: string; role: "manager" | "sales"; open: number }> }>;
  fromCenters: string[]; fromOwners: string[];
};

/**
 * Design option C: transfer one enquiry (from its page) or several (ticked in the call queue). Step 1 is the center,
 * among those of the same institution the person may transfer to (skipped when there is only one); step 2 the person
 * there, with how many open enquiries each already has, and an optional note. The server checks every rule again.
 */
export function TransferSheet({ ids, label, me, onClose, onDone }: { ids: string[]; label?: number; me: string; onClose: () => void; onDone: (moved: { moved: number; replanned?: number; center: string; person: string }) => void }) {
  const [options, setOptions] = useState<Options | null>(null);
  const [problem, setProblem] = useState("");
  const [centerId, setCenterId] = useState<string | null>(null);
  const [personId, setPersonId] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    enq<Options>("enq_transfer_options", { ids }).then(found => {
      if (!live) return;
      setOptions(found);
      // One center to choose from: straight to its people.
      if (found.centers.length === 1) setCenterId(found.centers[0].id);
    }, error => live && setProblem(error instanceof Error ? error.message : "Couldn't load where it can go."));
    return () => { live = false; };
  }, [ids]);

  const center = options?.centers.find(c => c.id === centerId);
  const person = center?.people.find(p => p.id === personId);
  const many = ids.length > 1;
  const title = many ? `Transfer ${ids.length} enquiries` : `Transfer ${label ? enquiryNo(label) : "enquiry"}`;
  const nowHere = (id: string) => options?.fromCenters.length === 1 && options.fromCenters[0] === id;
  const nowWith = (id: string) => options?.fromOwners.length === 1 && options.fromOwners[0] === id && Boolean(center && nowHere(center.id));

  async function transfer() {
    if (!center || !person) { setProblem("Choose who it goes to."); return; }
    setBusy(true); setProblem("");
    try { onDone(await enq("enq_transfer", { ids, centerId: center.id, ownerId: person.id, note: note.trim() })); }
    catch (error) { setProblem(error instanceof Error ? error.message : "Couldn't transfer. Try again."); setBusy(false); }
  }

  return <Sheet title={title} onClose={onClose}>
    {options && <p className="-mt-2 mb-3 text-sm text-slate-600">
      {center ? <>Step 2 of {options.centers.length > 1 ? 2 : 1} · who at <span className="font-medium text-slate-900">{center.name}</span></> : <>Step 1 of 2 · which center{options.institution && <> of {options.institution}</>}</>}
    </p>}
    {!options && !problem && <div className="space-y-2" aria-busy="true">{[0, 1, 2].map(i => <div key={i} className="h-14 animate-pulse rounded-xl bg-slate-100" />)}</div>}

    {options && !center && <>
      {!options.centers.length && <p className="rounded-xl border border-dashed px-4 py-6 text-center text-sm text-slate-600">There&apos;s no open center to transfer to.</p>}
      <ul className="grid gap-2 sm:grid-cols-2">
        {options.centers.map(c => <li key={c.id}><button type="button" onClick={() => { setCenterId(c.id); setPersonId(null); }}
          className="flex min-h-16 w-full items-center gap-2 rounded-xl border px-3 py-2 text-left hover:bg-brand-softer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40">
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium">{c.name}</span>
            <span className="flex items-center gap-1 text-xs text-slate-500">{c.city && <><MapPin className="size-3" aria-hidden />{c.city} · </>}{c.people.length} {c.people.length === 1 ? "person" : "people"}{nowHere(c.id) && " · now here"}</span>
          </span>
          <ChevronRight className="size-4 shrink-0 text-slate-400" aria-hidden />
        </button></li>)}
      </ul>
    </>}

    {options && center && <>
      {options.centers.length > 1 && <button type="button" onClick={() => { setCenterId(null); setPersonId(null); }} className="-ml-1 mb-2 flex h-10 items-center gap-1 rounded-lg px-1 text-sm font-medium text-brand-text hover:underline">
        <ArrowLeft className="size-4" aria-hidden />Another center</button>}
      {!center.people.length && <p className="rounded-xl border border-dashed px-4 py-6 text-center text-sm text-slate-600">Nobody works at {center.name} yet. Add a manager or sales person in Institutions Setup.</p>}
      <ul role="radiogroup" aria-label={`People at ${center.name}`} className="space-y-1.5">
        {center.people.map(p => {
          const on = personId === p.id;
          return <li key={p.id}><button type="button" role="radio" aria-checked={on} onClick={() => setPersonId(p.id)}
            className={cn("flex min-h-14 w-full items-center gap-3 rounded-xl border px-3 py-2 text-left hover:bg-brand-softer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40", on && "border-brand bg-brand-soft")}>
            <span className={cn("flex size-5 shrink-0 items-center justify-center rounded-full border", on ? "border-brand bg-brand text-white" : "border-slate-300")}>{on && <Check className="size-3.5" aria-hidden />}</span>
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-2"><span className="truncate font-medium">{p.id === me ? "You" : p.name}</span>
                <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold", p.role === "manager" ? "bg-amber-100 text-amber-900" : "bg-brand-soft text-brand-text")}>{p.role === "manager" ? "Manager" : "Sales"}</span></span>
              <span className="block text-xs text-slate-500">{p.open} open {p.open === 1 ? "enquiry" : "enquiries"}{nowWith(p.id) && " · handling it now"}</span>
            </span>
          </button></li>;
        })}
      </ul>
      {center.people.length > 0 && <label className="mt-4 grid gap-1.5 text-sm font-medium">Note for them <span className="text-xs font-normal text-slate-500">Optional · saved in the history</span>
        <textarea value={note} onChange={event => setNote(event.target.value)} maxLength={300} rows={2} placeholder="Wants the blue frock in 4Y, call after 5 pm"
          className="rounded-md border border-input bg-surface px-3 py-2 text-base sm:text-sm" /></label>}
    </>}

    {problem && <p role="alert" className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">{problem}</p>}
    {center && center.people.length > 0 && <Button type="button" onClick={() => void transfer()} disabled={busy} className="mt-4 h-11 w-full rounded-xl text-[15px] font-semibold">
      {busy ? "Transferring…" : person ? `Transfer${many ? ` ${ids.length}` : ""} to ${person.id === me ? "yourself" : person.name.split(" ")[0]}` : "Choose who it goes to"}</Button>}
  </Sheet>;
}
