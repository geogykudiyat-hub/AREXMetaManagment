"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRightLeft, Check, Inbox, ListChecks, Plus, RefreshCw, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { forgetRequestedEnquiry, requestedEnquiryId, usePulse } from "@/components/app-shell";
import { ContactButtons } from "@/components/enquiries/contact-buttons";
import { EnquiryDetail } from "@/components/enquiries/enquiry-detail";
import { NewEnquiry } from "@/components/enquiries/new-enquiry";
import { TransferSheet } from "@/components/enquiries/transfer-sheet";
import { useOrg } from "@/components/org/shared";
import { callState, enq, enquiryNo, showPhone, stateStyle, when, type EnquiryList, type EnquiryRow } from "@/components/enquiries/shared";
import { cn } from "@/lib/utils";

/** The three views of the queue: what needs a call now, tomorrow's and the coming week's. */
const views = [
  { key: "next", label: "Next to call" },
  { key: "tomorrow", label: "Tomorrow" },
  { key: "week", label: "This week" },
] as const;
type View = typeof views[number]["key"];
/** Design option A: the call queue, with the chosen enquiry beside it from 1024 px wide and on its own page below that. */
export function EnquiriesScreen() {
  const { user, staff, rev: pulseRev } = usePulse();
  const admin = user.role === "admin";
  const me = String(user.id);
  const [view, setView] = useState<View>("next");
  const [everyone, setEveryone] = useState(false);
  const [list, setList] = useState<EnquiryList | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [more, setMore] = useState(false);
  const [selected, setSelected] = useState<string | null>(requestedEnquiryId);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState("");
  const [detailKey, setDetailKey] = useState(0);
  const seen = useRef<string | undefined>(undefined);
  // Managers see "My centers" (every enquiry at the centers they manage) where administrators see "Everyone".
  const org = useOrg();
  const manager = !admin && Boolean(org?.me.manages);
  const owner = (admin || manager) && everyone ? undefined : me;
  // Design option C: administrators and managers tick several enquiries and transfer them together.
  const canTransfer = admin || manager;
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [transferring, setTransferring] = useState(false);
  const togglePick = (id: string) => setPicked(current => current.includes(id) ? current.filter(x => x !== id) : [...current, id]);
  const stopPicking = () => { setPicking(false); setPicked([]); };
  const centerNames = new Map(org?.centers.map(c => [c.id, c.name]));

  const fetchPage = useCallback((offset: number) => enq<EnquiryList>("enq_list", { contact: view, state: "OPEN", owner, offset }), [view, owner]);
  const apply = useCallback((result: EnquiryList, offset: number) => {
    setError("");
    setMore(result.rows.length > 50);
    const rows = result.rows.slice(0, 50);
    setList(current => offset && current ? { rows: [...current.rows, ...rows] } : { rows });
    if (!offset && result.contact) setCounts(result.contact);
  }, []);
  const failed = (loadError: unknown) => setError(loadError instanceof Error ? loadError.message : "Couldn't load enquiries.");
  const load = useCallback((offset = 0) => fetchPage(offset).then(result => apply(result, offset), failed), [fetchPage, apply]);

  // A slower answer for a view no longer shown is ignored.
  useEffect(() => {
    let live = true;
    fetchPage(0).then(result => { if (live) apply(result, 0); }, loadError => { if (live) failed(loadError); });
    return () => { live = false; };
  }, [fetchPage, apply]);

  // The app's one pulse (AppShell) says when anything changed: then the list, and the open enquiry, reload.
  useEffect(() => {
    if (!pulseRev) return;
    const first = seen.current === undefined; seen.current = pulseRev;
    if (!first) void load().then(() => setDetailKey(k => k + 1));
  }, [pulseRev, load]);

  // Opened from an alert: coming from another page, the request was read above; while here, the bell sends an event.
  useEffect(() => {
    forgetRequestedEnquiry();
    const onOpen = (event: Event) => setSelected((event as CustomEvent<string>).detail);
    window.addEventListener("open-enquiry", onOpen);
    return () => window.removeEventListener("open-enquiry", onOpen);
  }, []);

  const changed = () => { void load(); };

  return <div className="flex flex-col">

    <div className="mx-auto w-full max-w-7xl flex-1 lg:grid lg:grid-cols-[400px_1fr] lg:gap-6 lg:px-6 lg:py-6">
      <section aria-label="Call queue" className={cn("px-4 py-4 sm:px-6 lg:p-0", selected && "hidden lg:block")}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-2xl font-bold tracking-tight">Hello, {user.fullName.split(" ")[0]}</h2>
          <Button onClick={() => setAdding(true)} className="h-10 rounded-xl px-3.5 font-semibold"><Plus /> New enquiry</Button>
          {(admin || manager) && <div role="group" aria-label="Whose enquiries" className="flex rounded-xl bg-slate-100 p-1 text-sm">
            {[["Mine", false], [admin ? "Everyone" : "My centers", true]].map(([label, value]) => <button key={String(label)} type="button" aria-pressed={everyone === value} onClick={() => { if (everyone !== value) { setList(null); setPicked([]); setEveryone(value as boolean); } }}
              className={cn("h-9 rounded-lg px-3 font-medium text-slate-600", everyone === value && "bg-surface text-foreground shadow-sm")}>{label}</button>)}
          </div>}
        </div>
        <nav aria-label="Which calls" className="-mx-4 mt-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0">
          {views.map(v => {
            const n = v.key === "next" ? counts.next : counts[v.key];
            return <button key={v.key} type="button" aria-pressed={view === v.key} onClick={() => { if (view !== v.key) { setList(null); setPicked([]); setView(v.key); } }}
              className={cn("flex h-10 shrink-0 items-center gap-2 rounded-full border px-4 text-sm font-medium", view === v.key ? "border-brand bg-brand text-white" : "border-border bg-surface text-slate-700 hover:bg-brand-softer")}>
              {v.label}{n !== undefined && <span className={cn("rounded-full px-1.5 text-xs", view === v.key ? "bg-white/20" : "bg-slate-100")}>{n}</span>}
            </button>;
          })}
        </nav>
        {canTransfer && list && list.rows.length > 0 && <div className="mt-3 flex justify-end">
          {picking
            ? <button type="button" onClick={() => setPicked(picked.length === list.rows.length ? [] : list.rows.map(r => r.id))} className="flex h-10 items-center gap-1.5 rounded-lg px-2 text-sm font-medium text-brand-text hover:bg-brand-softer">
              <ListChecks className="size-4" aria-hidden />{picked.length === list.rows.length ? "Clear all" : "Select all shown"}</button>
            : <button type="button" onClick={() => setPicking(true)} className="flex h-10 items-center gap-1.5 rounded-lg px-2 text-sm font-medium text-brand-text hover:bg-brand-softer">
              <ArrowRightLeft className="size-4" aria-hidden />Select to transfer</button>}
        </div>}
        {view === "next" && (counts.over ?? 0) > 0 && <p className="mt-3 text-sm text-rose-700">{counts.over} {counts.over === 1 ? "enquiry is" : "enquiries are"} overdue.</p>}

        <div className="mt-4 space-y-2.5">
          {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error} <button type="button" className="ml-1 font-semibold underline" onClick={() => void load()}>Try again</button></div>}
          {!list && !error && Array.from({ length: 3 }, (_, i) => <div key={i} className="h-[118px] animate-pulse rounded-2xl bg-slate-100" />)}
          {list && list.rows.length === 0 && <Empty view={view} onAdd={() => setAdding(true)} />}
          {list?.rows.map(row => <QueueCard key={row.id} row={row} active={row.id === selected} ownerName={owner ? undefined : row.owner === me ? "You" : staff.get(row.owner)}
            centerName={owner || !row.center ? undefined : centerNames.get(row.center)} onOpen={() => setSelected(row.id)}
            picking={picking} picked={picked.includes(row.id)} onPick={() => togglePick(row.id)} />)}
          {more && <Button variant="outline" className="h-11 w-full rounded-xl" onClick={() => void load(list?.rows.length ?? 0)}><RefreshCw /> Show more</Button>}
        </div>
        {/* Stays in view while ticking: above the phone's bottom tabs, at the foot of the list on wider screens. */}
        {picking && <div className="sticky bottom-[calc(5rem+env(safe-area-inset-bottom))] z-30 mt-3 flex items-center gap-2 rounded-2xl border bg-surface p-2 shadow-lg md:bottom-4">
          <button type="button" onClick={stopPicking} aria-label="Stop selecting" className="flex size-11 shrink-0 items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100"><X className="size-5" aria-hidden /></button>
          <p className="min-w-0 flex-1 text-sm font-medium">{picked.length ? `${picked.length} selected` : "Tick the enquiries to move"}</p>
          <Button type="button" disabled={!picked.length} onClick={() => setTransferring(true)} className="h-11 rounded-xl px-4 font-semibold"><ArrowRightLeft /> Transfer{picked.length ? ` ${picked.length}` : ""}</Button>
        </div>}
      </section>

      <section aria-label="Enquiry" className={cn("min-w-0", !selected && "hidden lg:block")}>
        {selected
          ? <EnquiryDetail key={selected} refresh={detailKey} id={selected} user={user} staff={staff} onBack={() => setSelected(null)} onChanged={changed} />
          : <div className="flex h-full min-h-80 flex-col items-center justify-center rounded-3xl border border-dashed text-center text-slate-500"><Inbox className="size-8" aria-hidden /><p className="mt-2 text-sm">Choose an enquiry to see it here.</p></div>}
      </section>
    </div>

    {transferring && <TransferSheet ids={picked} label={picked.length === 1 ? list?.rows.find(r => r.id === picked[0])?.no : undefined} me={me} onClose={() => setTransferring(false)}
      onDone={moved => { setTransferring(false); stopPicking(); toast.success(`${moved.moved} ${moved.moved === 1 ? "enquiry" : "enquiries"} transferred to ${moved.person} at ${moved.center}`); setDetailKey(k => k + 1); changed(); }} />}
    {adding && <NewEnquiry user={user} staff={staff} onClose={() => setAdding(false)} onCreated={id => { setAdding(false); setSelected(id); changed(); toast.success("Enquiry added"); }} onOpen={id => { setAdding(false); setSelected(id); }} />}
  </div>;
}

function QueueCard({ row, active, ownerName, centerName, onOpen, picking, picked, onPick }: { row: EnquiryRow; active: boolean; ownerName?: string; centerName?: string; onOpen: () => void; picking: boolean; picked: boolean; onPick: () => void }) {
  const state = callState(row);
  const [stateLabel, stateClass] = state ? stateStyle[state] : ["", ""];
  const wanted = row.items?.map(([name, colour, size]) => [name, colour, size].filter(Boolean).join(" · ")).join(", ");
  const why = row.ask ? "Ask why they didn't buy" : row.back ? "Back in stock" : !row.contacted ? "New: reply soon" : row.tried > 0 ? `${row.tried} ${row.tried === 1 ? "try" : "tries"} so far` : "";
  return <article className={cn("rounded-2xl border bg-surface p-3.5 transition-shadow hover:shadow-sm", active && !picking && "border-brand ring-2 ring-brand/25", picked && "border-brand bg-brand-softer")}>
    <button type="button" onClick={picking ? onPick : onOpen} className="block w-full text-left focus-visible:outline-none"
      {...(picking ? { role: "checkbox", "aria-checked": picked, "aria-label": `Select ${enquiryNo(row.no)}` } : { "aria-label": `Open ${enquiryNo(row.no)}` })}>
      <div className="flex items-start justify-between gap-2">
        {picking && <span className={cn("mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-md border-2", picked ? "border-brand bg-brand text-white" : "border-slate-300 bg-surface")}>{picked && <Check className="size-4" aria-hidden />}</span>}
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{enquiryNo(row.no)}{row.name && <span className="font-normal text-slate-600"> · {row.name}</span>}</p>
          <p className="text-sm text-slate-500">{showPhone(row.phone)}{ownerName && <> · {ownerName}</>}{centerName && <> · {centerName}</>}</p>
        </div>
        {state && <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold", stateClass)}>{stateLabel}</span>}
      </div>
      {wanted && <p className="mt-1.5 truncate text-sm text-slate-700">{wanted}</p>}
      <p className="mt-1 text-xs text-slate-500">{[why, row.due_at && when(row.due_at)].filter(Boolean).join(" · ")}</p>
    </button>
    {!picking && <ContactButtons phone={row.phone} size="sm" className="mt-3" />}
  </article>;
}

function Empty({ view, onAdd }: { view: View; onAdd: () => void }) {
  return <div className="rounded-2xl border border-dashed bg-surface px-5 py-10 text-center">
    <p className="font-semibold">{view === "next" ? "Nobody to call right now" : view === "tomorrow" ? "No calls planned for tomorrow" : "No calls planned this week"}</p>
    <p className="mt-1 text-sm text-slate-500">New chats show up here as soon as they&apos;re added.</p>
    <Button className="mt-4 h-11 rounded-xl px-5" onClick={onAdd}><Plus /> New enquiry</Button>
  </div>;
}
