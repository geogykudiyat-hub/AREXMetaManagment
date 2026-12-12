"use client";
import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, ArrowRightLeft, Ban, Megaphone, PhoneCall, ReceiptIndianRupee, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import type { SessionUser } from "@/components/use-session";
import { ContactButtons } from "@/components/enquiries/contact-buttons";
import { SoldSheet } from "@/components/customers/sold-sheet";
import { TransferSheet } from "@/components/enquiries/transfer-sheet";
import { StageBar } from "@/components/enquiries/stage-bar";
import { openOutcome } from "@/components/enquiries/pending-call";
import { plans, startTrack, triesLeft, type Calendar, type Track } from "@/lib/enquiry-schedule";
import { calendarFor, categoriesOf, refreshOrgIfOld, useOrg } from "@/components/org/shared";
import { AdvertPicker, advertInput, useAdverts } from "@/components/enquiries/advert-picker";
import { CategoryPicker, splitProducts } from "@/components/enquiries/category-picker";
import {
  callState, enq, enquiryNo, falseTypes, itemResults, labelStage, labels, labelStyle, lostReasons, showPhone, sources, stateStyle, statuses, when,
  type Enquiry, type Item, type SaveResult, type Status,
} from "@/components/enquiries/shared";
import { cn } from "@/lib/utils";

const field = "h-11 w-full rounded-md border border-input bg-transparent px-3 text-base outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 sm:text-sm dark:bg-input/30";
const card = "rounded-2xl border bg-surface p-4 sm:p-5";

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
  // Hours and days off saved elsewhere since this device last asked (reopening plans a call).
  useEffect(() => { refreshOrgIfOld(); }, []);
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
  // A call outcome saved in the window over this page (components/enquiries/outcome-window.tsx).
  useEffect(() => {
    // Only a change to this enquiry reloads it.
    const changed = (event: Event) => { if ((event as CustomEvent<string>).detail === id) void load(); };
    window.addEventListener("enquiry-changed", changed);
    return () => window.removeEventListener("enquiry-changed", changed);
  }, [load, id]);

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
  // Its center's categories; an enquiry from before centers were recorded gets those of every center this person sees.
  const centerCategories = !org ? [] : [...new Set((e.center_id ? categoriesOf(org, e.center_id) : org.categories).filter(c => c.active).map(c => c.name))];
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
          {open && <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-semibold", labelStyle[e.label ?? "new"])}>{e.label ? labels[e.label] : "New"}</span>}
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
      <StageBar e={e} variant="path" className="mt-4" />
      {e.dnc && <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800">This person asked not to be contacted.</p>}
      <div className="mt-4 flex flex-wrap gap-2">
        {!e.dnc && <ContactButtons phone={e.phone} enquiry={open ? e : undefined} />}
        {open && <Button type="button" disabled={busy} onClick={() => setClosing("WON")} className="h-11 rounded-xl bg-emerald-700 px-5 text-[15px] font-semibold text-white hover:bg-emerald-800"><ReceiptIndianRupee /> Create sale</Button>}
      </div>
    </header>

    {open && <FollowUp e={e} />}
    <Wants key={e.version} e={e} busy={busy} save={save} options={centerCategories} />
    {e.source === "AD" && e.center_id && <CameFrom key={`advert-${e.version}`} e={e} center={e.center_id} busy={busy} save={save} />}
    {open ? <CloseActions onPick={setClosing} /> : <Outcome e={e} busy={busy} save={save} calendar={calendarFor(org, e.center_id, e.owner_id)} />}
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
      onDone={moved => { setTransferring(false); toast.success(`Transferred to ${moved.person} at ${moved.center}${moved.replanned ? ". Its call moved to the next open time" : ""}`); void load(); onChanged(); }} />}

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

/** The next follow-up: which schedule it's on, when the next try is due, and Update call outcome. */
function FollowUp({ e }: { e: Enquiry }) {
  const track = (e.track in plans ? e.track : "new") as Track;
  const left = triesLeft(track, e.tries?.length ?? 0);
  return <section className={card} aria-labelledby="follow-up">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h2 id="follow-up" className="font-bold">Next follow-up</h2>
        <p className="mt-1 text-sm text-slate-700">{e.dnc ? "Follow-ups are stopped. They asked not to be contacted." : e.due_at ? `${when(e.due_at)} · ${plans[track].name}` : plans[track].name}</p>
        {!e.dnc && <p className="text-xs text-slate-500">{left} {left === 1 ? "try" : "tries"} left on this schedule{e.track === "scheduled" ? ", as they asked to be called later" : ""}</p>}
      </div>
      {!e.dnc && <Button type="button" variant="outline" onClick={() => openOutcome({ id: e.id, no: e.no, channel: "call" })} className="h-11 rounded-xl"><PhoneCall /> Update call outcome</Button>}
    </div>
  </section>;
}

/**
 * What they want (option A, 8 Dec): the categories from the center's own list (searchable, one or more) and the
 * products typed freely. Saved together; a product typed the same as before keeps what was recorded about it.
 */
function Wants({ e, busy, save, options }: { e: Enquiry; busy: boolean; save: Save; options: string[] }) {
  const typed = e.items.map(i => [i.name, i.colour, i.size].filter(Boolean).join(" ")).join(", ");
  const [categories, setCategories] = useState(e.categories);
  const [products, setProducts] = useState(typed);
  const open = e.status === "OPEN";
  // Categories saved earlier that aren't in the center's list any more still show, so nothing is lost by saving.
  const all = [...options, ...e.categories.filter(c => !options.includes(c))];
  const productsChanged = products !== typed;
  const dirty = productsChanged || categories.join("|") !== e.categories.join("|");
  // Everything recorded about a saved product, sent back unchanged (the list replaces the enquiry's products).
  const keep = (i: Item) => ({ id: i.id, name: i.name, colour: i.colour, size: i.size, category: i.category, product_id: i.product_id, result: i.result, why: i.why, qty: i.qty, price: i.price });
  async function submit(event: FormEvent) {
    event.preventDefault();
    const names = splitProducts(products);
    // Products go back only when the text changed. A product typed the same as before keeps its record, once.
    const used = new Set<string>();
    const items = productsChanged ? names.map(name => {
      const same = e.items.find(i => !used.has(i.id) && [i.name, i.colour, i.size].filter(Boolean).join(" ").toLowerCase() === name.toLowerCase());
      if (same) { used.add(same.id); return keep(same); }
      return { id: crypto.randomUUID(), name };
    }) : undefined;
    const changes = [categories.join("|") !== e.categories.join("|") && `Categories: ${categories.join(", ") || "none"}`, productsChanged && `Products: ${names.join(", ") || "none"}`].filter(Boolean).join(" · ");
    await save({ categories }, [["What they want updated", changes]], items ? { items } : {}, "Saved");
  }
  // How each saved product turned out (Waiting for stock is what raises "Back in stock" later).
  const setResult = (target: Item, result: string) => void save({}, [[`${target.name}: ${itemResults[result].toLowerCase()}`]], { items: e.items.map(i => ({ ...keep(i), result: i.id === target.id ? result : i.result })) });
  return <form onSubmit={event => void submit(event)} className={cn("space-y-4", card)} aria-labelledby="wants">
    <h2 id="wants" className="font-bold">What they want</h2>
    <CategoryPicker options={all} value={categories} onChange={setCategories} label="Category they want" disabledText={!open ? "None recorded" : undefined} />
    <label className="grid gap-1.5 text-sm font-medium">Products asked for <span className="text-xs font-normal text-slate-500">Type them as they say them, one per line or with commas</span>
      <textarea value={products} onChange={event => setProducts(event.target.value)} readOnly={!open} rows={3} maxLength={1000} placeholder="Gold chain 22 g, ruby earrings"
        className="w-full rounded-md border border-input bg-transparent px-3 py-2 text-base outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 sm:text-sm" /></label>
    {open && dirty && <div className="flex gap-2">
      <Button type="button" variant="outline" className="h-11 rounded-xl" onClick={() => { setCategories(e.categories); setProducts(typed); }}>Undo</Button>
      <Button type="submit" disabled={busy} className="h-11 flex-1 rounded-xl font-semibold">{busy ? "Saving…" : "Save"}</Button>
    </div>}
    {e.items.length > 0 && <div>
      <p className="text-sm font-medium">How each turned out {dirty && open && <span className="text-xs font-normal text-slate-500">Save the products first</span>}</p>
      <ul className="mt-1 divide-y">
        {e.items.map(i => <li key={i.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 py-2">
          <span className="min-w-0 flex-1 basis-40 text-sm">{[i.name, i.colour, i.size].filter(Boolean).join(" ")}</span>
          <select aria-label={`How ${i.name} turned out`} value={i.result} disabled={busy || dirty || !open || i.result === "BOUGHT"} onChange={event => setResult(i, event.target.value)}
            className="h-10 w-full rounded-md border border-input bg-surface px-2 text-sm disabled:opacity-70 sm:w-52">
            {Object.entries(itemResults).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </li>)}
      </ul>
    </div>}
  </form>;
}

/**
 * Which campaign and ad it came from: changed here any time, also after the sale. The list is asked for only when
 * Change is tapped.
 */
function CameFrom({ e, center, busy, save }: { e: Enquiry; center: string; busy: boolean; save: Save }) {
  const [editing, setEditing] = useState(false);
  const list = useAdverts(center, editing);
  const start = { campaign: e.ad_campaign_id ?? "none", ad: e.ad_id ?? "" };
  const [value, setValue] = useState(start);
  const changed = value.campaign !== start.campaign || value.ad !== start.ad;
  return <section className={card} aria-labelledby="came-from">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0 flex-1 basis-48"><h2 id="came-from" className="font-bold">Ad campaign</h2>
        {!editing && <><p className="mt-1 text-sm break-words">{e.ad_campaign_id ? e.ad_campaign_name || "Campaign" : "Not recorded"}</p>{e.ad_id && <p className="text-xs break-words text-slate-500">Ad: {e.ad_name || "Ad"}</p>}</>}</div>
      {!editing && <Button type="button" variant="outline" className="h-11 rounded-xl" onClick={() => setEditing(true)}>{e.ad_campaign_id ? "Change" : "Choose"}</Button>}
    </div>
    {editing && <div className="mt-3 space-y-3">
      {list && !list.length && !e.ad_campaign_id ? <p className="text-sm text-slate-600">No campaigns to choose from. This center&apos;s ad account may not be set up, or nothing has run in the last month.</p>
        : <AdvertPicker list={list} value={value} onChange={setValue} saved={e.ad_campaign_id ? { campaign: [e.ad_campaign_id, e.ad_campaign_name || "Campaign"], ad: e.ad_id ? [e.ad_id, e.ad_name || "Ad"] : undefined } : undefined} />}
      <div className="flex gap-2">
        <Button type="button" variant="outline" className="h-11 rounded-xl" onClick={() => { setValue(start); setEditing(false); }}>Cancel</Button>
        <Button type="button" disabled={busy || !changed} className="h-11 flex-1 rounded-xl font-semibold" onClick={() => void save({}, [], { advert: advertInput(value) }, "Saved")}>{busy ? "Saving…" : "Save"}</Button>
      </div>
    </div>}
  </section>;
}

function CloseActions({ onPick }: { onPick: (status: Status) => void }) {
  // Sold is the Create sale button at the top of the page.
  const options: Array<[Status, string]> = [["LOST", "Didn't buy"], ["NOREPLY", "Unreachable"], ["UNQUALIFIED", "Not qualified"], ["FALSE", "False lead"]];
  return <section className={card} aria-labelledby="close">
    <h2 id="close" className="font-bold">Close this enquiry</h2>
    <div className="mt-3 flex flex-wrap gap-2">{options.map(([status, label]) => <Button key={status} variant="outline" className="h-11 rounded-xl" onClick={() => onPick(status)}>{label}</Button>)}</div>
  </section>;
}

/** Closes an enquiry any way but sold (a sale has its own window, SoldSheet). */
function CloseSheet({ status, busy, onClose, save }: { status: Status; e: Enquiry; busy: boolean; onClose: () => void; save: Save }) {
  const [reason, setReason] = useState(status === "FALSE" ? falseTypes[0] : lostReasons[0]);
  const [detail, setDetail] = useState("");
  const titles: Partial<Record<Status, string>> = { LOST: "Didn't buy", NOREPLY: "Close as unreachable", UNQUALIFIED: "Not qualified", FALSE: "False lead" };
  async function submit(event: FormEvent) {
    event.preventDefault();
    const closed = { status, closed_at: new Date().toISOString(), due_at: null, due_end: null, review: false, ask_loss: false };
    if (status === "LOST") {
      await save({ ...closed, lost_reason: reason, lost_detail: detail.trim() || null }, [["Didn't buy", [reason, detail.trim()].filter(Boolean).join(": ")]], { close_items: true }, "Closed");
    } else if (status === "FALSE") {
      await save({ ...closed, false_type: reason }, [["False lead", reason]], { keep_prior: true, close_items: true }, "Closed");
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
function Outcome({ e, busy, save, calendar }: { e: Enquiry; busy: boolean; save: Save; calendar: Calendar }) {
  // A reopened sale goes back to the stage its label stands for (a sale is stage 6).
  const reopen = () => {
    const now = new Date();
    void save({ status: "OPEN", closed_at: null, lost_reason: null, lost_detail: null, false_type: null, won_value: null, ...startTrack("scheduled", now.getTime(), "checkin", calendar), ...(e.status === "WON" ? { stage: e.label ? labelStage[e.label] : 2 } : {}) }, [["Reopened"]], e.status === "FALSE" ? { use_prior: true } : {}, "Reopened");
  };
  const text = e.status === "WON" ? `Sold${e.won_value ? ` for ₹${e.won_value.toLocaleString("en-IN")}` : ""}` : e.status === "LOST" ? `Didn't buy: ${e.lost_reason ?? "reason not recorded"}${e.lost_detail ? ` (${e.lost_detail})` : ""}` : e.status === "FALSE" ? `False lead: ${e.false_type ?? ""}` : statuses[e.status];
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

