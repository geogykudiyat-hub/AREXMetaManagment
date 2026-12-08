"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRightLeft, CalendarOff, Check, ChevronRight, ListChecks, Plus, ReceiptIndianRupee, RefreshCw, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { forgetRequestedEnquiry, requestedEnquiryId, usePulse } from "@/components/app-shell";
import { ContactButtons } from "@/components/enquiries/contact-buttons";
import { EnquiryDetail } from "@/components/enquiries/enquiry-detail";
import { NewEnquiry } from "@/components/enquiries/new-enquiry";
import { TransferSheet } from "@/components/enquiries/transfer-sheet";
import { QuickSheet, type QuickMode } from "@/components/enquiries/quick-sheets";
import { addedRange, FilterPanel, saveFilters, savedFilters, type Filters } from "@/components/enquiries/filter-panel";
import { StageBar } from "@/components/enquiries/stage-bar";
import { useOrg } from "@/components/org/shared";
import { callState, enq, enquiryNo, showPhone, stateStyle, statuses, when, type EnquiryList, type EnquiryRow } from "@/components/enquiries/shared";
import { istDate } from "@/lib/enquiry-schedule";
import { cn } from "@/lib/utils";

/** The three views of the queue: what needs a call now, tomorrow's and the coming week's. */
const views = [
  { key: "next", label: "Next to call" },
  { key: "tomorrow", label: "Tomorrow" },
  { key: "week", label: "This week" },
  { key: "all", label: "All" },
] as const;
type View = typeof views[number]["key"];
/**
 * Design option A: the call queue. Since 8 Dec (option A again) the list fills the page and an enquiry opens on its own page.
 * Rework option A (8 Dec): every card shows its stage bar (tap it to change the stage) and a Create sale button.
 * Filters option A (8 Dec): the filter panel above the queue (components/enquiries/filter-panel.tsx).
 */
export function EnquiriesScreen() {
  const { user, staff, rev: pulseRev } = usePulse();
  const admin = user.role === "admin";
  const me = String(user.id);
  const [view, setView] = useState<View>("next");
  const [filters, setFilters] = useState<Filters>(() => savedFilters(user.id));
  const [qInput, setQInput] = useState("");
  const [q, setQ] = useState("");
  const [added, setAdded] = useState<Record<string, number>>();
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
  const owner = (admin || manager) && !filters.mine ? undefined : me;
  // Next to call, Tomorrow and This week are about open enquiries; a search looks through all of them.
  const showViews = filters.state === "OPEN" && !q;
  const changeFilters = (next: Filters) => { setFilters(next); saveFilters(user.id, next); setPicked([]); };
  useEffect(() => { const t = setTimeout(() => setQ(qInput.trim()), 300); return () => clearTimeout(t); }, [qInput]);
  // Design option C: administrators and managers tick several enquiries and transfer them together.
  const canTransfer = admin || manager;
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [transferring, setTransferring] = useState(false);
  const togglePick = (id: string) => setPicked(current => current.includes(id) ? current.filter(x => x !== id) : [...current, id]);
  const stopPicking = () => { setPicking(false); setPicked([]); };
  const centerNames = new Map(org?.centers.map(c => [c.id, c.name]));
  // Create sale or the stage picker, opened from a card.
  const [quick, setQuick] = useState<{ id: string; no: number; mode: QuickMode } | null>(null);

  const fetchPage = useCallback((offset: number) => enq<EnquiryList>("enq_list", {
    contact: showViews && view !== "all" ? view : undefined, state: filters.state, label: filters.label || undefined, source: filters.source || undefined,
    center: filters.center || undefined, sort: filters.sort || undefined, q: q || undefined, owner, offset, ...addedRange(filters),
  }), [view, owner, filters, q, showViews]);
  const apply = useCallback((result: EnquiryList, offset: number) => {
    setError("");
    setMore(result.rows.length > 50);
    const rows = result.rows.slice(0, 50);
    setList(current => offset && current ? { rows: [...current.rows, ...rows] } : { rows });
    if (!offset && result.contact) setCounts(result.contact);
    if (!offset) setAdded(result.added);
  }, []);
  const failed = (loadError: unknown) => setError(loadError instanceof Error ? loadError.message : "Couldn't load enquiries.");
  const load = useCallback((offset = 0) => fetchPage(offset).then(result => apply(result, offset), failed), [fetchPage, apply]);

  // A slower answer for a view no longer shown is ignored.
  useEffect(() => {
    let live = true;
    fetchPage(0).then(result => { if (live) apply(result, 0); }, loadError => { if (live) failed(loadError); });
    return () => { live = false; };
  }, [fetchPage, apply]);

  // A save made on this device reloads at once, so the pulse that the same save sets off is skipped (one reload, not two).
  const ownSave = useRef(0);
  // The app's one pulse (AppShell) says when anything changed: then the list, and the open enquiry, reload.
  useEffect(() => {
    if (!pulseRev) return;
    const first = seen.current === undefined; seen.current = pulseRev;
    if (first) return;
    if (Date.now() - ownSave.current < 60_000) { ownSave.current = 0; return; }
    void load().then(() => setDetailKey(k => k + 1));
  }, [pulseRev, load]);

  // Option A (8 Dec): the queue fills the page; an enquiry opens on its own page, and Back returns to the same place.
  const listScroll = useRef(0);
  const openEnquiry = useCallback((id: string) => { listScroll.current = window.scrollY; setSelected(id); window.scrollTo(0, 0); }, []);

  // Opened from an alert: coming from another page, the request was read above; while here, the bell sends an event.
  useEffect(() => {
    forgetRequestedEnquiry();
    const onOpen = (event: Event) => openEnquiry((event as CustomEvent<string>).detail);
    window.addEventListener("open-enquiry", onOpen);
    return () => window.removeEventListener("open-enquiry", onOpen);
  }, [openEnquiry]);
  // A call outcome saved in its window (components/enquiries/outcome-window.tsx): the queue reloads.
  useEffect(() => {
    const onChanged = () => { ownSave.current = Date.now(); void load(); };
    window.addEventListener("enquiry-changed", onChanged);
    return () => window.removeEventListener("enquiry-changed", onChanged);
  }, [load]);

  const changed = () => { ownSave.current = Date.now(); void load(); };
  const backToList = () => { setSelected(null); requestAnimationFrame(() => window.scrollTo(0, listScroll.current)); };

  return <div className="flex flex-col">
    {selected ? <section aria-label="Enquiry" className="mx-auto w-full max-w-4xl sm:py-2 lg:px-6 lg:py-6">
      <EnquiryDetail key={selected} refresh={detailKey} id={selected} user={user} staff={staff} onBack={backToList} onChanged={changed} backLabel="Call queue" />
    </section>
    : <div className="mx-auto w-full max-w-7xl px-4 py-4 sm:px-6 lg:py-6">
      <FilterPanel q={qInput} onQ={setQInput} f={filters} onChange={changeFilters} manage={admin || manager} added={added} onAdd={() => setAdding(true)}
        centers={(org?.centers ?? []).filter(c => c.active !== false)} />

      <TodayOff />
      <section aria-label="Call queue" className="mt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {showViews && <nav aria-label="Which calls" className="-mx-4 flex min-w-0 gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0">
            {views.map(v => {
              const n = v.key === "all" ? counts[""] : counts[v.key];
              return <button key={v.key} type="button" aria-pressed={view === v.key} onClick={() => { if (view !== v.key) { setList(null); setPicked([]); setView(v.key); } }}
                className={cn("flex h-10 shrink-0 items-center gap-2 rounded-full border px-4 text-sm font-medium", view === v.key ? "border-brand bg-brand text-white" : "border-border bg-surface text-slate-700 hover:bg-brand-softer")}>
                {v.label}{n !== undefined && <span className={cn("rounded-full px-1.5 text-xs", view === v.key ? "bg-white/20" : "bg-slate-100")}>{n}</span>}
              </button>;
            })}
          </nav>}
          {!showViews && list && <p className="text-sm text-slate-600">{list.rows.length}{more ? "+" : ""} {list.rows.length === 1 && !more ? "enquiry" : "enquiries"}{q ? ` matching "${q}"` : ""}</p>}
          {canTransfer && list && list.rows.length > 0 && <div className="ml-auto">
            {picking
              ? <button type="button" onClick={() => setPicked(picked.length === list.rows.length ? [] : list.rows.map(r => r.id))} className="flex h-10 items-center gap-1.5 rounded-lg px-2 text-sm font-medium text-brand-text hover:bg-brand-softer">
                <ListChecks className="size-4" aria-hidden />{picked.length === list.rows.length ? "Clear all" : "Select all shown"}</button>
              : <button type="button" onClick={() => setPicking(true)} className="flex h-10 items-center gap-1.5 rounded-lg px-2 text-sm font-medium text-brand-text hover:bg-brand-softer">
                <ArrowRightLeft className="size-4" aria-hidden />Select to transfer</button>}
          </div>}
        </div>
        {showViews && view === "next" && (counts.over ?? 0) > 0 && <p className="mt-3 text-sm text-rose-700">{counts.over} {counts.over === 1 ? "enquiry is" : "enquiries are"} overdue.</p>}

        {error && <div role="alert" className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error} <button type="button" className="ml-1 font-semibold underline" onClick={() => void load()}>Try again</button></div>}
        {list && list.rows.length === 0 && <div className="mt-4"><Empty view={showViews ? view : "filtered"} onAdd={() => setAdding(true)} /></div>}
        {/* One card across on phones, two on tablets, three on laptops. */}
        <div className="mt-4 grid items-start gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {!list && !error && Array.from({ length: 6 }, (_, i) => <div key={i} className="h-[150px] animate-pulse rounded-2xl bg-slate-100" />)}
          {list?.rows.map(row => <QueueCard key={row.id} row={row} ownerName={owner ? undefined : row.owner === me ? "You" : staff.get(row.owner)}
            centerName={owner || !row.center ? undefined : centerNames.get(row.center)} onOpen={() => openEnquiry(row.id)}
            picking={picking} picked={picked.includes(row.id)} onPick={() => togglePick(row.id)} onQuick={mode => setQuick({ id: row.id, no: row.no, mode })} />)}
        </div>
        {more && <Button variant="outline" className="mt-3 h-11 w-full rounded-xl" onClick={() => void load(list?.rows.length ?? 0)}><RefreshCw /> Show more</Button>}
        {/* Stays in view while ticking: above the phone's bottom tabs, at the foot of the list on wider screens. */}
        {picking && <div className="sticky bottom-[calc(5rem+env(safe-area-inset-bottom))] z-30 mx-auto mt-3 flex max-w-xl items-center gap-2 rounded-2xl border bg-surface p-2 shadow-lg md:bottom-4">
          <button type="button" onClick={stopPicking} aria-label="Stop selecting" className="flex size-11 shrink-0 items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100"><X className="size-5" aria-hidden /></button>
          <p className="min-w-0 flex-1 text-sm font-medium">{picked.length ? `${picked.length} selected` : "Tick the enquiries to move"}</p>
          <Button type="button" disabled={!picked.length} onClick={() => setTransferring(true)} className="h-11 rounded-xl px-4 font-semibold"><ArrowRightLeft /> Transfer{picked.length ? ` ${picked.length}` : ""}</Button>
        </div>}
      </section>
    </div>}

    {quick && <QuickSheet id={quick.id} no={quick.no} mode={quick.mode} onMode={mode => setQuick({ ...quick, mode })} onClose={() => setQuick(null)}
      onSaved={() => { setDetailKey(k => k + 1); changed(); }} onOpen={() => { openEnquiry(quick.id); setQuick(null); }} />}
    {transferring && <TransferSheet ids={picked} label={picked.length === 1 ? list?.rows.find(r => r.id === picked[0])?.no : undefined} me={me} onClose={() => setTransferring(false)}
      onDone={moved => { setTransferring(false); stopPicking(); toast.success(`${moved.moved} ${moved.moved === 1 ? "enquiry" : "enquiries"} transferred to ${moved.person} at ${moved.center}${replannedText(moved.replanned)}`); setDetailKey(k => k + 1); changed(); }} />}
    {adding && <NewEnquiry user={user} staff={staff} onClose={() => setAdding(false)} onCreated={id => { setAdding(false); openEnquiry(id); changed(); toast.success("Enquiry added"); }} onOpen={id => { setAdding(false); openEnquiry(id); }} />}
  </div>;
}

function QueueCard({ row, ownerName, centerName, onOpen, picking, picked, onPick, onQuick }: { row: EnquiryRow; ownerName?: string; centerName?: string; onOpen: () => void; picking: boolean; picked: boolean; onPick: () => void; onQuick: (mode: QuickMode) => void }) {
  const state = callState(row);
  const [stateLabel, stateClass] = state ? stateStyle[state] : ["", ""];
  const wanted = row.items?.map(([name, colour, size]) => [name, colour, size].filter(Boolean).join(" · ")).join(", ");
  const why = row.ask ? "Ask why they didn't buy" : row.back ? "Back in stock" : !row.contacted ? "New: reply soon" : row.tried > 0 ? `${row.tried} ${row.tried === 1 ? "try" : "tries"} so far` : "";
  return <article className={cn("rounded-2xl border bg-surface p-3.5 transition-shadow hover:shadow-sm", picked && "border-brand bg-brand-softer")}>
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
    {picking || row.status !== "OPEN" ? <StageBar e={row} className="mt-2.5" />
      : <button type="button" onClick={() => onQuick("stage")} aria-label={`Change the stage of ${enquiryNo(row.no)}`} className="-mx-1.5 mt-1.5 flex w-[calc(100%+0.75rem)] items-center gap-2 rounded-lg px-1.5 py-1.5 text-left hover:bg-brand-softer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40">
        <StageBar e={row} className="min-w-0 flex-1" /><ChevronRight className="size-4 shrink-0 text-slate-400" aria-hidden /></button>}
    {!picking && <div className="mt-2 flex flex-wrap items-center gap-1.5">
      {!row.dnc && <ContactButtons phone={row.phone} size="sm" compact enquiry={row.status === "OPEN" ? row : undefined} />}
      {row.status !== "OPEN" ? <span className="ml-auto rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">{statuses[row.status]}</span>
      : <button type="button" onClick={() => onQuick("sale")} className="ml-auto inline-flex h-11 items-center gap-1.5 rounded-xl border border-emerald-700/30 bg-emerald-50 px-3 text-sm font-semibold text-emerald-800 hover:bg-emerald-100 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-emerald-600/30"><ReceiptIndianRupee className="size-4" aria-hidden /> Create sale</button>}
    </div>}
  </article>;
}

function Empty({ view, onAdd }: { view: View | "filtered"; onAdd: () => void }) {
  const title = { next: "Nobody to call right now", tomorrow: "No calls planned for tomorrow", week: "No calls planned this week", all: "No open enquiries", filtered: "No enquiries match" }[view];
  return <div className="rounded-2xl border border-dashed bg-surface px-5 py-10 text-center">
    <p className="font-semibold">{title}</p>
    <p className="mt-1 text-sm text-slate-500">{view === "filtered" ? "Change the search or the filters to see more." : "New chats show up here as soon as they're added."}</p>
    {view !== "filtered" && <Button className="mt-4 h-11 rounded-xl px-5" onClick={onAdd}><Plus /> New enquiry</Button>}
  </div>;
}

/** Who is away and which centers are closed today: their calls were moved to the next open day (days off, option A). */
/** ". 2 calls moved to their next open time.": calls a transfer re-planned around the new hours or days off. */
const replannedText = (n = 0) => n ? `. ${n} ${n === 1 ? "call" : "calls"} moved to the next open time` : "";

function TodayOff() {
  const org = useOrg();
  const { staff } = usePulse();
  const [today] = useState(() => istDate(Date.now()));
  const now = org?.daysOff.filter(d => d.from <= today && d.to >= today) ?? [];
  if (!now.length) return null;
  const centerName = (id: string) => org?.centers.find(c => c.id === id)?.name ?? "A center";
  const lines = now.map(d => d.userId === null
    ? `${centerName(d.centerId)} is closed today${d.reason ? ` (${d.reason})` : ""}.`
    : `${staff.get(String(d.userId)) ?? "Someone"} is away from ${centerName(d.centerId)} today${d.reason ? ` (${d.reason})` : ""}.`);
  return <div role="status" className="mt-3 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900">
    <CalendarOff className="mt-0.5 size-4 shrink-0" aria-hidden />
    <p>{[...new Set(lines)].join(" ")} Calls due today were moved to the next open day, and new ones are planned around it.</p>
  </div>;
}
