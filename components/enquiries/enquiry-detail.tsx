"use client";
import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, ArrowRightLeft, Ban, CheckCircle2, Megaphone, Plus, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet } from "@/components/ui/sheet";
import type { SessionUser } from "@/components/use-session";
import { ContactButtons } from "@/components/enquiries/contact-buttons";
import { SoldSheet } from "@/components/customers/sold-sheet";
import { TransferSheet } from "@/components/enquiries/transfer-sheet";
import { useOrg } from "@/components/org/shared";
import {
  callState, enq, enquiryNo, falseTypes, itemResults, labels, lostReasons, showPhone, sources, stateStyle, statuses, when,
  type Enquiry, type Item, type Label, type SaveResult, type Status,
} from "@/components/enquiries/shared";
import { cn } from "@/lib/utils";

const hour = 3600_000;
const field = "h-11 w-full rounded-md border border-input bg-transparent px-3 text-base outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 sm:text-sm dark:bg-input/30";
const card = "rounded-2xl border bg-surface p-4 sm:p-5";

/** 10 am India time, `days` days from today. */
function morning(days: number) {
  const ist = new Date(Date.now() + 5.5 * hour);
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() + days, 10) - 5.5 * hour);
}
const followUps = [
  { label: "In 2 hours", at: () => new Date(Date.now() + 2 * hour) },
  { label: "Tomorrow morning", at: () => morning(1) },
  { label: "In 3 days", at: () => morning(3) },
  { label: "Next week", at: () => morning(7) },
];
/** A follow-up is overdue 8 hours after it was due. */
const window8h = (at: Date) => ({ due_at: at.toISOString(), due_end: new Date(at.getTime() + 8 * hour).toISOString() });
/** How far along each label puts someone; a label never moves them back. */
const labelStage: Record<Label, number> = { browsing: 2, interested: 3, waiting: 3, ready: 4 };

/** backLabel: where Back goes when it isn't the call queue; such a Back shows at every width. */
export function EnquiryDetail({ id, user, staff, refresh, onBack, onChanged, backLabel }: { id: string; user: SessionUser; staff: Map<string, string>; refresh: number; onBack: () => void; onChanged: () => void; backLabel?: string }) {
  const [e, setE] = useState<Enquiry | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [closing, setClosing] = useState<Status | null>(null);
  const [transferring, setTransferring] = useState(false);
  const transferIds = useMemo(() => [id], [id]);
  const admin = user.role === "admin";
  const org = useOrg();
  const name = (staffId?: string | null) => !staffId ? "The system" : staffId === String(user.id) ? "You" : staff.get(staffId) ?? "A former colleague";

  const show = useCallback((found: Enquiry | null) => {
    if (!found) { setError("This enquiry isn't yours, or it no longer exists."); return; }
    setE(found); setError("");
  }, []);
  const failed = (loadError: unknown) => setError(loadError instanceof Error ? loadError.message : "Couldn't load this enquiry.");
  const load = useCallback(() => enq<Enquiry | null>("enq_get", { id }).then(show, failed), [id, show]);
  useEffect(() => {
    let live = true;
    enq<Enquiry | null>("enq_get", { id }).then(found => { if (live) show(found); }, loadError => { if (live) failed(loadError); });
    return () => { live = false; };
  }, [id, show, refresh]);

  /** Saves only the columns named. Another person's newer change wins: the page reloads and says so. */
  async function save(set: Record<string, unknown>, events: Array<[string, string?]>, extra: Record<string, unknown> = {}, done?: string) {
    if (!e || busy) return false;
    setBusy(true);
    try {
      const result = await enq<SaveResult>("enq_save", { id: e.id, version: e.version, set, events, ...extra });
      if (result.conflict) { toast.error("Someone else changed this enquiry just now. It's been reloaded: check it and try again."); await load(); return false; }
      if (result.taken) { toast.error("This number already has another open enquiry."); return false; }
      if (result.gone) { toast.error("This enquiry's number was removed, so it can't be reopened."); return false; }
      if (done) toast.success(done);
      await load(); onChanged(); return true;
    } catch (saveError) { toast.error(saveError instanceof Error ? saveError.message : "Couldn't save."); return false; }
    finally { setBusy(false); }
  }

  if (error) return <div className="px-4 py-4 sm:px-6 lg:p-0"><BackBar onBack={onBack} label={backLabel} /><p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">{error}</p></div>;
  if (!e) return <div className="space-y-3 px-4 py-4 sm:px-6 lg:p-0" aria-busy="true"><BackBar onBack={onBack} label={backLabel} /><div className="h-40 animate-pulse rounded-2xl bg-slate-100" /><div className="h-56 animate-pulse rounded-2xl bg-slate-100" /></div>;

  const open = e.status === "OPEN";
  const state = callState(e);
  // The center it was registered to (enquiries from before centers were recorded have none).
  const centerName = e.center_id ? org?.centers.find(c => c.id === e.center_id)?.name : undefined;
  return <article className="space-y-4 px-4 py-4 pb-10 sm:px-6 lg:p-0">
    <BackBar onBack={onBack} label={backLabel} />

    <header className={card}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-[22px] leading-tight font-bold tracking-tight">{enquiryNo(e.no)}{e.name && <span className="font-sans font-normal text-slate-600"> · {e.name}</span>}</h1>
          <p className="mt-0.5 text-slate-600">{showPhone(e.phone)}</p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-semibold", open ? "bg-brand-soft text-brand-text" : e.status === "WON" ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-700")}>{statuses[e.status]}</span>
          {e.label && open && <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">{labels[e.label]}</span>}
          {state && <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-semibold", stateStyle[state][1])}>{stateStyle[state][0]}</span>}
        </div>
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm sm:grid-cols-4">
        <Fact label="Came from" value={sources[e.source] ?? e.source} />
        <Fact label="Handled by" value={name(e.owner_id)} />
        {centerName && <Fact label="Center" value={centerName} />}
        <Fact label="Added" value={when(e.created_at)} />
        <Fact label={open ? "Next contact" : "Closed"} value={open ? (e.due_at ? when(e.due_at) : "Not planned") : when(e.closed_at)} />
      </dl>
      {e.dnc && <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800">This person asked not to be contacted.</p>}
      {!e.dnc && <ContactButtons phone={e.phone} className="mt-4" />}
    </header>

    {open && !e.dnc && <RecordContact e={e} busy={busy} save={save} />}
    {open && <LabelPicker e={e} busy={busy} save={save} />}
    <Products e={e} busy={busy} save={save} />
    {open ? <CloseActions onPick={setClosing} /> : <Outcome e={e} busy={busy} save={save} />}
    <Privacy e={e} busy={busy} save={save} />
    {/* Administrators transfer any open enquiry; managers those at centers they manage (the server checks again). */}
    {open && (admin || org?.centers.find(c => c.id === e.center_id)?.role === "manager") && <section className={card}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0"><p className="text-sm font-medium">Handled by {name(e.owner_id)}{centerName && <> at {centerName}</>}</p>
          <p className="text-xs text-slate-500">Move it to another center of this institution, or to someone else.</p></div>
        <Button type="button" variant="outline" disabled={busy} onClick={() => setTransferring(true)} className="h-11 rounded-xl"><ArrowRightLeft /> Transfer</Button>
      </div>
    </section>}
    {transferring && <TransferSheet ids={transferIds} label={e.no} me={String(user.id)} onClose={() => setTransferring(false)}
      onDone={moved => { setTransferring(false); toast.success(`Transferred to ${moved.person} at ${moved.center}`); void load(); onChanged(); }} />}

    <section className={card} aria-labelledby="history">
      <h2 id="history" className="font-bold">History</h2>
      <ol className="mt-3 space-y-3 border-l-2 border-slate-200 pl-4">
        {e.events.map(([at, actor, action, detail], i) => <li key={i} className="text-sm">
          <p><span className="font-medium">{action}</span>{detail && <span className="text-slate-600"> · {detail}</span>}</p>
          <p className="text-xs text-slate-500">{name(actor)} · {when(at)}</p>
        </li>)}
      </ol>
    </section>

    {closing && (() => {
      const closeSave: Save = async (set, events, extra, done) => { const ok = await save(set, events, extra, done); if (ok) setClosing(null); return ok; };
      return closing === "WON" ? <SoldSheet e={e} busy={busy} onClose={() => setClosing(null)} save={closeSave} /> : <CloseSheet status={closing} e={e} busy={busy} onClose={() => setClosing(null)} save={closeSave} />;
    })()}
  </article>;
}

type Save = (set: Record<string, unknown>, events: Array<[string, string?]>, extra?: Record<string, unknown>, done?: string) => Promise<boolean>;

function BackBar({ onBack, label }: { onBack: () => void; label?: string }) {
  return <div className={label ? "" : "lg:hidden"}><Button variant="ghost" className="-ml-3 h-11" onClick={onBack}><ArrowLeft /> {label ?? "Call queue"}</Button></div>;
}
function Fact({ label, value }: { label: string; value: string }) {
  return <div className="min-w-0"><dt className="text-xs text-slate-500">{label}</dt><dd className="truncate font-medium">{value}</dd></div>;
}

/** After a call or message: what happened, and when to get back to them. */
function RecordContact({ e, busy, save }: { e: Enquiry; busy: boolean; save: Save }) {
  const [talked, setTalked] = useState<boolean | null>(null);
  const [next, setNext] = useState(1);
  const [note, setNote] = useState("");
  const tries = e.tries.length + (talked === false ? 1 : 0);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (talked === null) return;
    const at = followUps[next].at(); const now = new Date().toISOString();
    const set: Record<string, unknown> = { ...window8h(at), track: "scheduled", ask_loss: false, review: false };
    if (talked) Object.assign(set, { first_contact_at: e.first_contact_at ?? now, replies: e.replies + 1, tries: [], stage: Math.max(e.stage, 2) });
    else set.tries = [...e.tries, Date.now()];
    const ok = await save(set, [[talked ? "Talked to them" : "No reply", note.trim()]], talked ? { contacted: true } : {}, `Next contact: ${followUps[next].label.toLowerCase()}`);
    if (ok) { setTalked(null); setNote(""); }
  }
  return <form onSubmit={event => void submit(event)} className={cn("space-y-3", card)} aria-labelledby="record">
    <h2 id="record" className="font-bold">Record a contact</h2>
    <div role="group" aria-label="What happened" className="grid grid-cols-2 gap-2">
      {[["Talked to them", true], ["No reply", false]].map(([label, value]) => <button key={String(label)} type="button" aria-pressed={talked === value} onClick={() => setTalked(value as boolean)}
        className={cn("h-11 rounded-xl border text-sm font-medium", talked === value ? "border-brand bg-brand-soft text-brand-text" : "hover:bg-brand-softer")}>{label as string}</button>)}
    </div>
    {talked !== null && <>
      <fieldset><legend className="mb-1.5 text-sm font-medium">Next contact</legend>
        <div className="flex flex-wrap gap-2">{followUps.map((f, i) => <button key={f.label} type="button" aria-pressed={next === i} onClick={() => setNext(i)}
          className={cn("h-10 rounded-full border px-3.5 text-sm", next === i ? "border-brand bg-brand text-white" : "hover:bg-brand-softer")}>{f.label}</button>)}</div>
      </fieldset>
      <label className="grid gap-1.5 text-sm font-medium">Note <span className="sr-only">(optional)</span>
        <textarea value={note} onChange={event => setNote(event.target.value)} rows={2} maxLength={500} placeholder={talked ? "Wants the blue one in 4Y, will pay on Friday" : "Rang twice, no answer"} className="w-full rounded-md border border-input bg-transparent px-3 py-2 text-base outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 sm:text-sm" />
      </label>
      {!talked && tries >= 3 && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">That&apos;s {tries} tries without a reply. You can also close it as &quot;No reply&quot; below.</p>}
      <Button type="submit" disabled={busy} className="h-11 w-full rounded-xl text-[15px] font-semibold">{busy ? "Saving…" : "Save"}</Button>
    </>}
  </form>;
}

function LabelPicker({ e, busy, save }: { e: Enquiry; busy: boolean; save: Save }) {
  const pick = (label: Label) => {
    if (label === e.label) return;
    const set: Record<string, unknown> = { label, stage: Math.max(e.stage, labelStage[label]) };
    if (label !== "browsing" && !e.qualified_at) set.qualified_at = new Date().toISOString();
    void save(set, [["Marked " + labels[label].toLowerCase()]]);
  };
  return <section className={card} aria-labelledby="where">
    <h2 id="where" className="font-bold">Where they are</h2>
    <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
      {(Object.keys(labels) as Label[]).map(label => <button key={label} type="button" disabled={busy} aria-pressed={e.label === label} onClick={() => pick(label)}
        className={cn("h-11 rounded-xl border px-2 text-sm font-medium disabled:opacity-60", e.label === label ? "border-brand bg-brand text-white" : "hover:bg-brand-softer")}>{labels[label]}</button>)}
    </div>
    <p className="mt-2 text-xs text-slate-500">Stage {e.stage} of 6</p>
  </section>;
}

/** What they asked for, and how each one turned out. */
function Products({ e, busy, save }: { e: Enquiry; busy: boolean; save: Save }) {
  const [adding, setAdding] = useState(false);
  const [item, setItem] = useState({ name: "", colour: "", size: "" });
  const keep = (i: Item) => ({ id: i.id, name: i.name, colour: i.colour, size: i.size, category: i.category, product_id: i.product_id, result: i.result, why: i.why, qty: i.qty, price: i.price });
  async function add(event: FormEvent) {
    event.preventDefault();
    if (!item.name.trim()) return;
    const ok = await save({}, [["Product added", item.name.trim()]], { items: [...e.items.map(keep), { id: crypto.randomUUID(), name: item.name.trim(), colour: item.colour.trim(), size: item.size.trim() }] });
    if (ok) { setItem({ name: "", colour: "", size: "" }); setAdding(false); }
  }
  const setResult = (target: Item, result: string) => void save({}, [[`${target.name}: ${itemResults[result].toLowerCase()}`]], { items: e.items.map(i => ({ ...keep(i), result: i.id === target.id ? result : i.result })) });
  return <section className={card} aria-labelledby="products">
    <div className="flex items-center justify-between gap-2"><h2 id="products" className="font-bold">Products asked about</h2>
      {e.status === "OPEN" && !adding && <Button variant="ghost" size="sm" className="h-10" onClick={() => setAdding(true)}><Plus /> Add</Button>}</div>
    {e.items.length === 0 && !adding && <p className="mt-2 text-sm text-slate-500">Nothing recorded yet.</p>}
    <ul className="mt-2 divide-y">
      {e.items.map(i => <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
        <div className="min-w-0"><p className="font-medium">{i.name}</p><p className="text-xs text-slate-500">{[i.colour, i.size, i.suggest].filter(Boolean).join(" · ")}</p></div>
        <select aria-label={`How ${i.name} turned out`} value={i.result} disabled={busy || e.status !== "OPEN" || i.result === "BOUGHT"} onChange={event => setResult(i, event.target.value)} className="h-10 rounded-md border border-input bg-surface px-2 text-sm disabled:opacity-70">
          {Object.entries(itemResults).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </li>)}
    </ul>
    {adding && <form onSubmit={event => void add(event)} className="mt-3 grid gap-2 sm:grid-cols-[1fr_120px_100px_auto]">
      <Input aria-label="Product" placeholder="Blue cotton frock" value={item.name} onChange={event => setItem({ ...item, name: event.target.value })} autoFocus required className="h-11 text-base sm:text-sm" />
      <Input aria-label="Colour" placeholder="Colour" value={item.colour} onChange={event => setItem({ ...item, colour: event.target.value })} className="h-11 text-base sm:text-sm" />
      <Input aria-label="Size" placeholder="Size" value={item.size} onChange={event => setItem({ ...item, size: event.target.value })} className="h-11 text-base sm:text-sm" />
      <div className="flex gap-2"><Button type="submit" disabled={busy} className="h-11 flex-1 rounded-xl">Add</Button><Button variant="ghost" className="h-11" onClick={() => setAdding(false)}>Cancel</Button></div>
    </form>}
  </section>;
}

function CloseActions({ onPick }: { onPick: (status: Status) => void }) {
  const options: Array<[Status, string]> = [["WON", "Sold"], ["LOST", "Didn't buy"], ["NOREPLY", "No reply"], ["UNQUALIFIED", "Not qualified"], ["FALSE", "Not a real enquiry"]];
  return <section className={card} aria-labelledby="close">
    <h2 id="close" className="font-bold">Close this enquiry</h2>
    <div className="mt-3 flex flex-wrap gap-2">{options.map(([status, label]) => <Button key={status} variant={status === "WON" ? "default" : "outline"} className="h-11 rounded-xl" onClick={() => onPick(status)}>{status === "WON" && <CheckCircle2 />}{label}</Button>)}</div>
  </section>;
}

/** Closes an enquiry any way but sold (sold has its own two-step sheet, SoldSheet). */
function CloseSheet({ status, busy, onClose, save }: { status: Status; e: Enquiry; busy: boolean; onClose: () => void; save: Save }) {
  const [reason, setReason] = useState(status === "FALSE" ? falseTypes[0] : lostReasons[0]);
  const [detail, setDetail] = useState("");
  const titles: Partial<Record<Status, string>> = { LOST: "Didn't buy", NOREPLY: "Close as no reply", UNQUALIFIED: "Not qualified", FALSE: "Not a real enquiry" };
  async function submit(event: FormEvent) {
    event.preventDefault();
    const closed = { status, closed_at: new Date().toISOString(), due_at: null, due_end: null, review: false, ask_loss: false };
    if (status === "LOST") {
      await save({ ...closed, lost_reason: reason, lost_detail: detail.trim() || null }, [["Didn't buy", [reason, detail.trim()].filter(Boolean).join(": ")]], { close_items: true }, "Closed");
    } else if (status === "FALSE") {
      await save({ ...closed, false_type: reason }, [["Not a real enquiry", reason]], { keep_prior: true, close_items: true }, "Closed");
    } else {
      await save({ ...closed, lost_detail: detail.trim() || null }, [[titles[status]!, detail.trim()]], { close_items: true }, "Closed");
    }
  }
  return <Sheet title={titles[status]!} onClose={onClose}>
    <form onSubmit={event => void submit(event)} className="space-y-4">
      {(status === "LOST" || status === "FALSE") && <label className="grid gap-1.5 text-sm font-medium">{status === "LOST" ? "Main reason" : "What was it?"}
        <select value={reason} onChange={event => setReason(event.target.value)} className={cn(field, "bg-surface")}>{(status === "LOST" ? lostReasons : falseTypes).map(r => <option key={r}>{r}</option>)}</select></label>}
      {status !== "FALSE" && <label className="grid gap-1.5 text-sm font-medium">Detail <span className="text-xs font-normal text-slate-500">Optional</span>
        <input value={detail} onChange={event => setDetail(event.target.value)} maxLength={200} placeholder={status === "LOST" ? "Found it cheaper elsewhere" : ""} className={field} /></label>}
      <Button type="submit" disabled={busy} className="h-11 w-full rounded-xl text-[15px] font-semibold">{busy ? "Saving…" : titles[status]}</Button>
    </form>
  </Sheet>;
}

/** A closed enquiry: how it ended, and the way back. */
function Outcome({ e, busy, save }: { e: Enquiry; busy: boolean; save: Save }) {
  const reopen = () => {
    const now = new Date();
    void save({ status: "OPEN", closed_at: null, lost_reason: null, lost_detail: null, false_type: null, won_value: null, track: "scheduled", tries: [], ...window8h(now) }, [["Reopened"]], e.status === "FALSE" ? { use_prior: true } : {}, "Reopened");
  };
  const text = e.status === "WON" ? `Sold${e.won_value ? ` for ₹${e.won_value.toLocaleString("en-IN")}` : ""}` : e.status === "LOST" ? `Didn't buy: ${e.lost_reason ?? "reason not recorded"}${e.lost_detail ? ` (${e.lost_detail})` : ""}` : e.status === "FALSE" ? `Not a real enquiry: ${e.false_type ?? ""}` : statuses[e.status];
  return <section className={card} aria-labelledby="outcome">
    <h2 id="outcome" className="font-bold">Outcome</h2>
    <p className="mt-1 text-sm">{text}</p>
    {!e.phone.startsWith("removed:") && <Button variant="outline" className="mt-3 h-11 rounded-xl" disabled={busy} onClick={reopen}><RotateCcw /> Reopen</Button>}
  </section>;
}

/** What this person asked about their own number. It applies to every enquiry from the same number. */
function Privacy({ e, busy, save }: { e: Enquiry; busy: boolean; save: Save }) {
  return <section className={card} aria-labelledby="privacy">
    <h2 id="privacy" className="font-bold">Their number</h2>
    <div className="mt-3 grid gap-2 sm:grid-cols-2">
      <Toggle icon={<Ban className="size-4" aria-hidden />} on={Boolean(e.dnc)} disabled={busy} label="Don't contact" hint="They asked not to be called or messaged."
        onChange={on => void save({ dnc: on, ...(on ? { meta_out: true } : {}) }, [[on ? "Asked not to be contacted" : "Do not contact lifted"]])} />
      <Toggle icon={<Megaphone className="size-4" aria-hidden />} on={Boolean(e.meta_out)} disabled={busy || Boolean(e.dnc)} label="Keep out of Meta Ads" hint="Their number is never sent to Meta."
        onChange={on => void save({ meta_out: on }, [[on ? "Kept out of Meta Ads" : "Allowed in Meta Ads"]])} />
    </div>
  </section>;
}
function Toggle({ icon, on, disabled, label, hint, onChange }: { icon: React.ReactNode; on: boolean; disabled: boolean; label: string; hint: string; onChange: (on: boolean) => void }) {
  return <button type="button" role="switch" aria-checked={on} disabled={disabled} onClick={() => onChange(!on)}
    className={cn("flex items-start gap-3 rounded-xl border p-3 text-left disabled:opacity-60", on ? "border-brand bg-brand-soft" : "hover:bg-brand-softer")}>
    <span className={cn("mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full", on ? "bg-brand text-white" : "bg-slate-100 text-slate-500")}>{icon}</span>
    <span><span className="block text-sm font-medium">{label}: {on ? "on" : "off"}</span><span className="block text-xs text-slate-500">{hint}</span></span>
  </button>;
}

