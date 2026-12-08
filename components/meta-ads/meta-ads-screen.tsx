"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, ArrowRight, Check, ChevronRight, CircleAlert, Megaphone, Minus, Plus, RefreshCw, Repeat, Search, Send, ShoppingBag, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet } from "@/components/ui/sheet";
import {
  ago, labelInfo, metaGet, metaPost, money, periodWords, rupeesOf, stageWords, statusTone, statusWords, when, type MetaCenter, type MetaLabel,
} from "@/components/meta-ads/shared";
import { ActiveChips, ChoiceChips, FilterGroup, FiltersButton, type ActiveFilter } from "@/components/filters";
import { itemResults, labels, sources as enquirySources } from "@/components/enquiries/shared";
import { cn } from "@/lib/utils";

/**
 * Meta Ads, laid out like the Dhruva app: "Advertising" over a large title, the center it is for, and the tabs Flow,
 * Report, By Advert and Audience beside it (a scrolling row on phones). There is no center picker: an administrator
 * sees the center they opened from Admin home, a manager their own center. Set-up stays in each center's page
 * (Institutions Setup → center → Meta Ads). Sales staff never get here (the server answers 403).
 */
export type MetaView = "flow" | "report" | "adverts" | "audience";

// The pages are in the app's menu (sidebar on laptops, tabs under the header on phones and tablets).
const titles: Record<MetaView, string> = { flow: "Flow", report: "Report", adverts: "By Advert", audience: "Audience" };

/* ---------------------------------------------------------------- the center, shared by the five pages */

let centersRequest: Promise<{ admin: boolean; centers: MetaCenter[] }> | null = null;
const loadCenters = (fresh = false) => { if (fresh) centersRequest = null; return (centersRequest ??= metaGet<{ admin: boolean; centers: MetaCenter[] }>("centers").catch(e => { centersRequest = null; throw e; })); };
// Only a manager of more than one center chooses which (administrators open one center from Admin home).
const pickedKey = "arex-meta-center";

function useCenters() {
  const [data, setData] = useState<{ admin: boolean; centers: MetaCenter[] } | null>(null);
  const [error, setError] = useState("");
  const [picked, setPicked] = useState("");
  useEffect(() => {
    let live = true;
    loadCenters().then(next => { if (live) { setData(next); setPicked(localStorage.getItem(pickedKey) ?? ""); } }, e => { if (live) setError(e instanceof Error ? e.message : "Couldn't load."); });
    return () => { live = false; };
  }, []);
  const several = Boolean(data && data.centers.length > 1);
  const center = data?.admin && several ? undefined : data?.centers.find(c => c.id === picked) ?? data?.centers[0];
  const choose = (id: string) => { localStorage.setItem(pickedKey, id); setPicked(id); };
  return { data, error, center, several, choose };
}

const stateWords = (c: MetaCenter) => c.state === "on" ? { text: `Sending · ${c.account}`, tone: "bg-emerald-50 text-emerald-800" }
  : c.state === "off" ? { text: `Switched off · ${c.account}`, tone: "bg-amber-50 text-amber-900" }
  : { text: c.account ? `${c.account} · not set up` : "No ad account yet", tone: "bg-slate-100 text-slate-600" };

export function MetaAdsScreen({ view }: { view: MetaView }) {
  const { data, error, center, several, choose } = useCenters();
  const [version, setVersion] = useState(0);
  const refresh = () => { void loadCenters(true); setVersion(v => v + 1); };
  const state = center ? stateWords(center) : null;

  return <main className="mx-auto w-full max-w-6xl px-4 py-5 sm:px-6 lg:py-8">
    <div className="flex items-end justify-between gap-4">
      <div className="min-w-0">
        <p className="flex items-center gap-1.5 text-xs font-bold tracking-[0.18em] text-brand-text uppercase"><Megaphone className="size-4" aria-hidden />Meta Ads</p>
        <h1 className="mt-1 font-serif text-4xl text-ink sm:text-5xl">{titles[view]}</h1>
        {center && <p className="mt-1.5 flex flex-wrap items-center gap-2 text-sm">
          <span className="font-semibold">{center.name}</span>
          {state && <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-medium", state.tone)}>{state.text}</span>}
        </p>}
      </div>
      <Button variant="outline" className="size-12 shrink-0 rounded-2xl" onClick={refresh} aria-label="Refresh" title="Refresh"><RefreshCw /></Button>
    </div>
    {/* A manager of several centers: which one (the server keeps them to their own). */}
    {!data?.admin && several && data && <div role="radiogroup" aria-label="Center" className="mt-4 flex flex-wrap gap-2">
      {data.centers.map(c => <button key={c.id} type="button" role="radio" aria-checked={center?.id === c.id} onClick={() => choose(c.id)}
        className={cn("h-10 rounded-full border px-4 text-sm font-medium", center?.id === c.id ? "border-brand bg-brand-soft text-brand-text" : "bg-surface text-slate-600")}>{c.name}</button>)}
    </div>}
    <div className="mt-6" key={`${center?.id}:${version}`}>
      {error ? <Problem text={error} />
      : !data ? <><div className="h-11 w-64 animate-pulse rounded-xl bg-slate-100" /><div className="mt-4 h-72 animate-pulse rounded-2xl bg-slate-100" /></>
      : !center ? <div className="mx-auto max-w-xl rounded-2xl border border-dashed bg-surface p-8 text-center">
          <p className="font-semibold">{data.admin && several ? "Open one center" : "No centers yet"}</p>
          <p className="mt-1 text-sm text-slate-600">{data.admin && several ? "Meta Ads works one center at a time. Go to Admin home (the grid icon beside the bell) and open the center whose adverts you want."
            : data.admin ? "Add a center in Institutions Setup first." : "You don't manage a center yet."}</p>
        </div>
      : <>
        {view === "flow" && <Flow centerId={center.id} />}
        {view === "report" && <Report centerId={center.id} />}
        {view === "adverts" && <Adverts centerId={center.id} refreshKey={version} />}
        {view === "audience" && <Audience center={center} />}
      </>}
    </div>
  </main>;
}

function useView<T>(load: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const reload = useCallback(() => load().then(next => { setData(next); setError(""); }, e => setError(e instanceof Error ? e.message : "Couldn't load.")), [load]);
  useEffect(() => { void reload(); }, [reload]);
  return { data, error, reload };
}
const Problem = ({ text }: { text: string }) => <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{text}</p>;
const Loading = () => <div className="grid gap-4 md:grid-cols-3">{[0, 1, 2].map(i => <div key={i} className="h-40 animate-pulse rounded-2xl bg-slate-100" />)}</div>;
const Card = ({ className, children }: { className?: string; children: React.ReactNode }) => <div className={cn("rounded-2xl border bg-surface p-4 sm:p-5", className)}>{children}</div>;

/* ---------------------------------------------------------------- Flow */

type FlowData = {
  admin: boolean; centerId: string; sending: boolean; attention: number; band: "off" | "attention" | "ok"; setupNeeded: boolean;
  account: null | { name: string; adAccount: string | null; state: string; lastSent: string | null; audienceAt: string | null; audiencesOn: number };
  figures: { first: number; repeat: number; accepted: number; waiting: number; held: number; refused: number };
  issues: Array<{ text: string; action: "report" | "setup" | "audience" | "none" }>;
  checks: Array<{ label: string; ok: boolean; optional?: boolean }>;
};

const Badge = ({ children }: { children: React.ReactNode }) =>
  <span className="inline-block rounded-full bg-slate-100 px-3 py-1.5 text-[11px] font-bold tracking-[0.14em] whitespace-nowrap text-slate-600 uppercase">{children}</span>;

/** The curved lines between the cards on a laptop: two in from the order cards, one out to the ad account. */
function Curves({ on, side }: { on: boolean; side: "in" | "out" }) {
  const paths = side === "in" ? ["M0 27 C 55 27, 45 50, 100 50", "M0 73 C 55 73, 45 50, 100 50"] : ["M0 50 L 100 50"];
  return <svg aria-hidden viewBox="0 0 100 100" preserveAspectRatio="none" className="hidden h-full w-full xl:block">
    {paths.map(d => <g key={d}>
      <path d={d} fill="none" vectorEffect="non-scaling-stroke" strokeWidth={2.5} className={on ? "stroke-brand" : "stroke-slate-300"} strokeOpacity={on ? 0.55 : 1} />
      {on && <path d={d} fill="none" vectorEffect="non-scaling-stroke" strokeWidth={3} strokeLinecap="round" strokeDasharray="1 16" className="meta-flow stroke-brand" />}
    </g>)}
  </svg>;
}

/** Phones and tablets: a short line down between the stacked cards. */
const Down = ({ on }: { on: boolean }) => <div aria-hidden className="flex justify-center py-1 xl:hidden">
  <div className="relative h-8 w-1"><span className={cn("absolute inset-0 rounded-full", on ? "bg-brand-line" : "bg-slate-200")} />
    {on && <span className="meta-dot-y absolute left-1/2 size-2 -translate-x-1/2 rounded-full bg-brand" />}</div>
</div>;

function Flow({ centerId }: { centerId: string }) {
  const load = useCallback(() => metaGet<FlowData>("flow", { center: centerId }), [centerId]);
  const { data, error } = useView(load);
  if (error) return <Problem text={error} />;
  if (!data) return <Loading />;
  const f = data.figures;
  const a = data.account;
  const chip = (text: string, tone: string) => <span className={cn("rounded-full px-3 py-1 text-sm font-semibold", tone)}>{text}</span>;
  const orderCard = (label: string, n: number, Icon: typeof ShoppingBag) => <div className="flex items-center gap-4 rounded-2xl border bg-surface p-4 shadow-sm sm:p-5">
    <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand-text"><Icon className="size-5" aria-hidden /></span>
    <span className="min-w-0 flex-1"><span className="block leading-snug font-bold text-ink sm:text-lg xl:text-base 2xl:text-lg">{label}</span><span className="block text-sm text-slate-600">Sent as Purchase</span></span>
    <span className="text-4xl font-extrabold text-ink tabular-nums xl:text-3xl 2xl:text-4xl">{n.toLocaleString("en-IN")}</span>
  </div>;
  const link = (issue: FlowData["issues"][number]) =>
    issue.action === "report" ? <Link href="/meta-ads/report?filter=attention" className="inline-flex h-10 items-center gap-1 rounded-lg px-3 text-sm font-semibold underline">See these<ArrowRight className="size-4" aria-hidden /></Link>
    : issue.action === "setup" ? <Link href={`/setup/centers/${data.centerId}?tab=meta`} className="inline-flex h-10 items-center gap-1 rounded-lg px-3 text-sm font-semibold underline">Open the center&apos;s Meta Ads<ArrowRight className="size-4" aria-hidden /></Link>
    : issue.action === "audience" ? <Link href="/meta-ads/audience" className="inline-flex h-10 items-center gap-1 rounded-lg px-3 text-sm font-semibold underline">Open Audience<ArrowRight className="size-4" aria-hidden /></Link> : null;
  const band = data.band === "ok" ? { tone: "border-emerald-200 bg-emerald-50 text-emerald-950", title: "Everything is working", text: `Last result accepted by Meta ${ago(a?.lastSent)}. The app sends each ad order as soon as it is confirmed.` }
    : data.band === "attention" ? { tone: "border-amber-200 bg-amber-50 text-amber-950", title: `${data.issues.length} ${data.issues.length === 1 ? "thing needs" : "things need"} a look`, text: "Sending is working." }
    : { tone: "border-slate-200 bg-slate-50 text-slate-900", title: "Nothing is being sent to Meta", text: "" };

  return <div className="space-y-5">
    <div className="meta-canvas rounded-3xl border bg-surface p-4 sm:p-6 lg:p-8">
      <div className="grid items-center xl:grid-cols-[minmax(0,1fr)_3.5rem_minmax(0,1.05fr)_3.5rem_minmax(0,1fr)]">
        <div className="space-y-3">
          <Badge>Last 24 hours, from this app</Badge>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-1">
            {orderCard("First order from an ad", f.first, ShoppingBag)}
            {orderCard("Repeat order from an ad", f.repeat, Repeat)}
          </div>
          <p className="text-sm text-slate-600">Every order from an enquiry with source Ad, once it is marked won.</p>
        </div>
        <Curves on={data.sending} side="in" /><Down on={data.sending} />
        <div className="mx-auto w-full max-w-md rounded-3xl border bg-surface px-5 py-7 text-center shadow-sm sm:px-6">
          <span className={cn("mx-auto flex size-24 items-center justify-center rounded-full", data.sending ? "bg-brand-soft" : "bg-slate-100")}>
            <span className={cn("flex size-16 items-center justify-center rounded-full text-white", data.sending ? "bg-brand" : "bg-slate-400")}><Send className="size-7" aria-hidden /></span>
          </span>
          <h3 className="mt-4 font-serif text-3xl text-ink">{data.sending ? "Sending now" : "Not sending"}</h3>
          <p className="mx-auto mt-2 max-w-xs text-sm text-slate-600">Leaves out names, addresses and items, then sends each result once.</p>
          <div className="mt-4 flex flex-col items-center gap-2">
            {chip(`${f.accepted.toLocaleString("en-IN")} accepted in 24 hours`, "bg-emerald-50 text-emerald-800")}
            {chip(`${f.waiting.toLocaleString("en-IN")} waiting`, "bg-slate-100 text-slate-700")}
            {f.held > 0 && chip(`${f.held} on hold`, "bg-amber-50 text-amber-900")}
            {f.refused > 0 && chip(`${f.refused} refused`, "bg-rose-50 text-rose-800")}
          </div>
        </div>
        <Curves on={data.sending} side="out" /><Down on={data.sending} />
        <div className="space-y-3">
          <Badge>To Meta ad account</Badge>
          <Link href="/meta-ads/report" className="flex items-center gap-4 rounded-2xl border bg-surface p-4 shadow-sm hover:border-brand sm:p-5">
            <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand-text"><Megaphone className="size-5" aria-hidden /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-lg leading-snug font-bold break-words text-ink">{a?.name ?? "No ad account yet"}</span>
              {a && <span className="block text-sm text-slate-600">Last purchase {ago(a.lastSent)} · {a.audiencesOn ? `audiences updated ${ago(a.audienceAt)}` : "no audience on"}</span>}
              <span className={cn("mt-2 inline-block rounded-full px-3 py-1 text-xs font-semibold whitespace-nowrap 2xl:text-sm", data.sending ? "bg-emerald-50 text-emerald-800" : "bg-slate-100 text-slate-600")}>{a?.state ?? "Not set up"}</span>
            </span>
            <ChevronRight className="size-5 shrink-0 text-slate-500" aria-hidden />
          </Link>
          <p className="text-sm text-slate-600">Choose it to see its results in the Report.</p>
        </div>
      </div>
    </div>

    <div role="status" className={cn("rounded-3xl border p-5 sm:px-8", band.tone)}>
      <p className="text-lg font-bold">{band.title}</p>
      {band.text && <p className="mt-0.5">{band.text}</p>}
      {data.issues.length > 0 && <ul className="mt-2 space-y-1">{data.issues.map(issue => <li key={issue.text} className="flex flex-wrap items-center gap-x-2">
        <CircleAlert className="size-4 shrink-0" aria-hidden /><span className="min-w-0 flex-1">{issue.text}</span>{link(issue)}</li>)}</ul>}
    </div>

    <div className="rounded-3xl border bg-surface p-5 sm:p-8">
      <h3 className="font-serif text-3xl text-ink">Checks</h3>
      <ul className="mt-4 grid gap-3 md:grid-cols-2">
        {data.checks.map(c => <li key={c.label} className="flex min-h-16 items-center gap-3 rounded-2xl bg-brand-softer px-4 py-3">
          <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-full", c.ok ? "bg-emerald-50 text-emerald-700" : c.optional ? "bg-slate-100 text-slate-500" : "bg-amber-50 text-amber-800")}>
            {c.ok ? <Check className="size-5" aria-label="Done" /> : c.optional ? <Minus className="size-5" aria-label="Not yet" /> : <CircleAlert className="size-5" aria-label="To do" />}
          </span>
          <span className={cn("text-base", !c.ok && "text-slate-600")}>{c.label}</span>
        </li>)}
      </ul>
    </div>
  </div>;
}

/* ---------------------------------------------------------------- Report */

type ResultRow = { id: string; order_no: string; stage: "first_order" | "repeat_order"; status: string; value_minor: number; occurred_at: string; opted_out: boolean };
type ReportData = { stages: Array<{ stage: "first_order" | "repeat_order"; n: number; value: number; sent: number; waiting: number; attention: number }>; rows: ResultRow[]; more: boolean };
type Filter = "all" | "attention" | "waiting" | "sent";
const filters: Array<[Filter, string]> = [["all", "All"], ["attention", "Needs attention"], ["waiting", "Waiting"], ["sent", "Accepted"]];

function Segmented<T extends string | number>({ value, options, onChange, label }: { value: T; options: Array<[T, string]>; onChange: (v: T) => void; label: string }) {
  return <div role="radiogroup" aria-label={label} className="inline-flex rounded-xl bg-slate-100 p-1">
    {options.map(([v, text]) => <button key={String(v)} type="button" role="radio" aria-checked={value === v} onClick={() => onChange(v)}
      className={cn("h-9 rounded-lg px-3 text-sm font-medium whitespace-nowrap text-slate-600", value === v && "bg-surface text-brand-text shadow-sm")}>{text}</button>)}
  </div>;
}

function Report({ centerId }: { centerId: string }) {
  const params = useSearchParams();
  const [days, setDays] = useState<7 | 30 | 90>(30);
  const [filter, setFilter] = useState<Filter>(params.get("filter") === "attention" ? "attention" : "all");
  const [q, setQ] = useState(""); const [search, setSearch] = useState("");
  // Pages loaded with "Show more", remembered for the first page they follow (a new first page starts again).
  const [pages, setPages] = useState<{ after: ReportData | null; rows: ResultRow[]; more: boolean | null }>({ after: null, rows: [], more: null });
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => { const t = setTimeout(() => setSearch(q.trim()), 350); return () => clearTimeout(t); }, [q]);
  const load = useCallback(() => metaGet<ReportData>("report", { center: centerId, days, filter, q: search }), [centerId, days, filter, search]);
  const { data, error, reload } = useView(load);
  const extra = pages.after === data ? pages.rows : [];
  const list = [...(data?.rows ?? []), ...extra];
  const hasMore = (pages.after === data ? pages.more : null) ?? data?.more ?? false;
  // Which results and the order search sit behind the Filters button; the period stays in view.
  const active: ActiveFilter[] = [
    filter !== "all" ? { key: "filter", label: filters.find(([k]) => k === filter)?.[1] ?? filter, onClear: () => setFilter("all") } : null,
    q.trim() ? { key: "q", label: `Order "${q.trim()}"`, onClear: () => setQ("") } : null,
  ].filter((x): x is ActiveFilter => Boolean(x));

  return <div className="space-y-4">
    <div className="flex items-center gap-2">
      <Segmented label="Period" value={days} onChange={setDays} options={[[7, "7 days"], [30, "30 days"], [90, "90 days"]]} />
      <FiltersButton className="ml-auto" active={active} onClearAll={() => { setFilter("all"); setQ(""); }}>
        <FilterGroup label="Show"><ChoiceChips value={filter} onChange={setFilter} options={filters} /></FilterGroup>
        <FilterGroup label="Order number"><label className="relative block"><span className="sr-only">Search by order number</span>
          <Search className="pointer-events-none absolute top-3 left-3 size-5 text-slate-400" aria-hidden />
          <Input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Order number" className="h-11 pl-10 text-base sm:text-sm" /></label></FilterGroup>
      </FiltersButton>
    </div>
    <ActiveChips active={active} />
    {error && <Problem text={error} />}
    {!data ? <Loading /> : <>
      <div className="grid gap-3 sm:grid-cols-2">
        {(["first_order", "repeat_order"] as const).map(stage => {
          const s = data.stages.find(x => x.stage === stage) ?? { n: 0, value: 0, sent: 0, waiting: 0, attention: 0 };
          const part = (n: number) => s.n ? `${(n / s.n) * 100}%` : "0%";
          return <Card key={stage}>
            <p className="text-sm text-slate-500">{stageWords[stage]}</p>
            <p className="mt-1 text-2xl font-bold tabular-nums">{s.n.toLocaleString("en-IN")} <span className="text-base font-medium text-slate-600">· {money(s.value)}</span></p>
            <div className="mt-3 flex h-2 overflow-hidden rounded-full bg-slate-100" role="img" aria-label={`${s.sent} accepted, ${s.waiting} waiting, ${s.attention} need attention`}>
              <span className="bg-emerald-500" style={{ width: part(s.sent) }} /><span className="bg-sky-400" style={{ width: part(s.waiting) }} /><span className="bg-amber-500" style={{ width: part(s.attention) }} />
            </div>
            <p className="mt-2 text-xs text-slate-500">{s.sent} accepted · {s.waiting} waiting · {s.attention} need attention</p>
          </Card>;
        })}
      </div>
      {!list.length ? <p className="rounded-2xl border border-dashed p-6 text-center text-sm text-slate-600">No results {filter === "all" ? "" : "like this "}in the last {days} days.</p>
      : <ul className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
        {list.map(r => <li key={r.id}><button type="button" onClick={() => setOpen(r.id)} className="flex min-h-16 w-full items-center gap-3 rounded-2xl border bg-surface px-4 py-3 text-left hover:bg-brand-softer">
          <span className="min-w-0 flex-1">
            <span className="block font-semibold">{r.order_no || "Order"} <span className="font-normal text-slate-500">· {money(r.value_minor)}</span></span>
            <span className="block truncate text-sm text-slate-500">{r.stage === "first_order" ? "First order" : "Repeat order"} · {when(r.occurred_at)}</span>
          </span>
          {r.opted_out ? <span className="text-slate-400" aria-label="Kept out of Meta Ads"><Minus className="size-5" aria-hidden /></span>
            : <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-xs font-medium", statusTone[r.status])}>{statusWords[r.status]}</span>}
        </button></li>)}
      </ul>}
      {hasMore && <Button variant="outline" className="h-11 w-full rounded-xl sm:w-auto" onClick={async () => {
        try { const next = await metaGet<ReportData>("report", { center: centerId, days, filter, q: search, offset: list.length }); setPages({ after: data, rows: [...extra, ...next.rows], more: next.more }); }
        catch (e) { toast.error(e instanceof Error ? e.message : "Couldn't load more."); }
      }}>Show more</Button>}
    </>}
    {open && <ResultSheet centerId={centerId} id={open} onClose={() => setOpen(null)} onChanged={() => { setOpen(null); void reload(); }} />}
  </div>;
}

type ResultDetail = {
  result: { id: string; order_no: string; stage: "first_order" | "repeat_order"; status: string; note: string | null; attempts: number; value_minor: number; currency: string; occurred_at: string; created_at: string; sent_at: string | null; opted_out: boolean };
  journey: Array<{ id: string; order_no: string; stage: string; status: string; value_minor: number; occurred_at: string }>;
  canSendAgain: boolean;
};

function ResultSheet({ centerId, id, onClose, onChanged }: { centerId: string; id: string; onClose: () => void; onChanged: () => void }) {
  const load = useCallback(() => metaGet<ResultDetail>("result", { center: centerId, id }), [centerId, id]);
  const { data, error } = useView(load);
  const [busy, setBusy] = useState(false);
  const r = data?.result;
  return <Sheet title={r ? `Order ${r.order_no}` : "Result"} onClose={onClose}>
    {error && <Problem text={error} />}
    {!r ? !error && <div className="h-40 animate-pulse rounded-xl bg-slate-100" /> : <div className="space-y-4">
      <p className={cn("inline-block rounded-full px-3 py-1 text-sm font-semibold", r.opted_out ? "bg-slate-100 text-slate-600" : statusTone[r.status])}>{r.opted_out ? "Kept out of Meta Ads" : statusWords[r.status]}</p>
      {r.note && <p className="rounded-xl bg-slate-50 p-3 text-sm text-slate-700">{r.note}</p>}
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
        <dt className="text-slate-500">Stage</dt><dd>{r.stage === "first_order" ? "First order" : "Repeat order"}</dd>
        <dt className="text-slate-500">Amount</dt><dd>{money(r.value_minor, r.currency)}</dd>
        <dt className="text-slate-500">Sale</dt><dd>{when(r.occurred_at)}</dd>
        <dt className="text-slate-500">Sent</dt><dd>{r.sent_at ? when(r.sent_at) : "Not yet"}</dd>
        <dt className="text-slate-500">Tries</dt><dd>{r.attempts}</dd>
      </dl>
      {data.journey.length > 0 && <div><h3 className="text-sm font-semibold">Other results for this person</h3>
        <ul className="mt-1 divide-y rounded-xl border">{data.journey.map(j => <li key={j.id} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
          <span>{j.order_no} · {when(j.occurred_at)}</span><span className={cn("rounded-full px-2 py-0.5 text-xs", statusTone[j.status])}>{statusWords[j.status]}</span></li>)}</ul></div>}
      {data.canSendAgain && <Button disabled={busy} className="h-11 w-full rounded-xl text-[15px] font-semibold" onClick={async () => {
        setBusy(true);
        try { await metaPost({ action: "send_again", centerId, id }); toast.success("Sending again"); onChanged(); } catch (e) { toast.error(e instanceof Error ? e.message : "Couldn't send again."); } finally { setBusy(false); }
      }}>{busy ? "Sending…" : "Send again"}</Button>}
    </div>}
  </Sheet>;
}

/* ---------------------------------------------------------------- By Advert */

type Advert = { id: string; campaign: string; adset: string; ad: string; spend: number; chats: number; leads: number; purchases: number; value: number; chatCost: number | null; leadCost: number | null; purchaseCost: number | null; raw: Array<[string, number]> };
type AdvertData = { ready: false } | { ready: true; account: string; shared: string[]; fetchedAt: string; totals: { spend: number; chats: number; leads: number; purchases: number; value: number }; ads: Advert[] };

function Adverts({ centerId, refreshKey }: { centerId: string; refreshKey: number }) {
  const [days, setDays] = useState<7 | 30 | 90>(30);
  const load = useCallback(() => metaGet<AdvertData>("adverts", { center: centerId, days, refresh: refreshKey ? "1" : undefined }), [centerId, days, refreshKey]);
  const { data, error } = useView(load);
  return <div className="space-y-4">
    <Segmented label="Period" value={days} onChange={setDays} options={[[7, "7 days"], [30, "30 days"], [90, "90 days"]]} />
    {error && <Problem text={error} />}
    {!data ? !error && <Loading /> : !data.ready ? <p className="rounded-2xl border border-dashed p-6 text-center text-sm text-slate-600">This center&apos;s ad account isn&apos;t set up yet, so Meta&apos;s figures can&apos;t be read.</p> : <>
      <p className="text-sm text-slate-600">From Meta, for {data.account}{data.shared.length ? ` (shared with ${data.shared.join(", ")}, so these are their adverts too)` : ""} · India time · updated {ago(data.fetchedAt)}</p>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {([["Spent", rupeesOf(data.totals.spend)], ["Chats started", data.totals.chats], ["Leads", data.totals.leads], ["Purchases", data.totals.purchases], ["Purchase value", rupeesOf(data.totals.value)]] as const).map(([label, value]) =>
          <div key={label} className="rounded-xl bg-slate-100 p-3"><dt className="text-xs text-slate-600">{label}</dt><dd className="mt-1 text-xl font-bold tabular-nums">{typeof value === "number" ? value.toLocaleString("en-IN") : value}</dd></div>)}
      </dl>
      {!data.ads.length ? <p className="rounded-2xl border border-dashed p-6 text-center text-sm text-slate-600">No advert spent money in the last {days} days.</p>
      : <ul className="grid gap-3 md:grid-cols-2">{data.ads.map(ad => <li key={ad.id}><Card>
        <p className="truncate text-xs text-slate-500">{ad.campaign} › {ad.adset}</p>
        <p className="truncate font-bold">{ad.ad || "Advert"}</p>
        <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {([["Spent", rupeesOf(ad.spend), null], ["Chats", ad.chats, ad.chatCost], ["Leads", ad.leads, ad.leadCost], ["Purchases", ad.purchases, ad.purchaseCost]] as const).map(([label, value, cost]) =>
            <div key={label}><dt className="text-xs text-slate-500">{label}</dt><dd className="font-semibold tabular-nums">{value}</dd>{cost !== null && <dd className="text-xs text-slate-500">{cost ? `${rupeesOf(cost)} each` : "–"}</dd>}</div>)}
        </dl>
        {ad.raw.length > 0 && <details className="mt-3 text-sm"><summary className="cursor-pointer py-1 text-brand-text">Everything Meta counted</summary>
          <ul className="mt-1 space-y-0.5 text-xs text-slate-600">{ad.raw.map(([type, n]) => <li key={type} className="flex justify-between gap-2"><span className="break-all">{type}</span><span className="tabular-nums">{n}</span></li>)}</ul></details>}
      </Card></li>)}</ul>}
    </>}
  </div>;
}

/* ---------------------------------------------------------------- Audience (design option A: Meta's label groups) */

type AudienceList = {
  id: string; kind: "LABEL" | "TIER" | "VALUE" | "CUSTOM"; sources: string[] | null; label: MetaLabel | null; scope: "ALL" | "CATEGORY" | null; categoryId: string | null; category: string | null; days: number | null;
  name: string; enabled: boolean; sent: number; syncedAt: string | null; failed: boolean; note: string | null; lookalike: boolean; lookalikeMade: boolean; lookalikeNote: string | null;
};
type AudiencesData = { admin: boolean; ready: boolean; lists: AudienceList[]; categories: Array<{ id: string; name: string }>; tiers: number; tierList: Array<{ id: string; label: string }>; minimum: number; periods: number[] };
type Step = "type" | "label" | "details" | "lookalike" | "custom";
type Draft = { group: "customers" | "engaged"; label: MetaLabel | null; categoryId: string | null; days: number };

function Switch({ on, label, busy, onChange }: { on: boolean; label: string; busy?: boolean; onChange: (on: boolean) => void }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={busy} onClick={() => onChange(!on)}
    className={cn("relative h-8 w-14 shrink-0 rounded-full transition-colors disabled:opacity-60", on ? "bg-brand" : "bg-slate-200")}>
    <span className={cn("absolute top-1 left-1 size-6 rounded-full bg-white shadow transition-transform", on && "translate-x-6")} />
  </button>;
}

const listStatus = (l: AudienceList) => !l.enabled ? { text: "Off", tone: "bg-slate-100 text-slate-600" }
  : l.failed ? { text: "Didn't update", tone: "bg-rose-50 text-rose-800" }
  : l.syncedAt ? { text: "Kept in Meta", tone: "bg-emerald-50 text-emerald-800" } : { text: "Sending…", tone: "bg-sky-50 text-sky-800" };

/**
 * Custom audience ticks (design option A): the options the enquiry module records, and the customer data. Each group is
 * [key, title, options]; a stored tick is "key:value". Ticks in a group are alternatives; ticked groups must all hold.
 */
type TickGroup = [string, string, Array<[string, string]>];
const enquiryGroups: TickGroup[] = [
  ["status", "Status", [["OPEN", "Open"], ["WON", "Won"], ["LOST", "Lost"], ["NOCONNECT", "Couldn't connect"], ["UNQUALIFIED", "Not qualified"], ["FALSE", "False lead (spam or wrong number)"]]],
  ["label", "Label", [["new", "New"], ["hot", labels.hot], ["related", labels.related], ["just", labels.just]]],
  ["source", "Source", Object.entries(enquirySources)],
  ["item", "Item result", Object.entries(itemResults)],
];
const customerGroups = (tiers: Array<{ id: string; label: string }>): TickGroup[] => [
  ["tier", "Value tier (spend in the period)", tiers.map(t => [t.id, t.label])],
  ["times", "Purchases in the period", [["1", "Once"], ["2", "Twice or more"]]],
  ["recent", "Last purchase", [["in", "In the last 3 months"], ["out", "Not in the last 3 months"]]],
];
/** "Status: Lost or Couldn't connect · Spent at least ₹5,000", for the list and its details. */
function customText(sources: string[] | null, tiers: Array<{ id: string; label: string }>) {
  const by = new Map<string, string[]>();
  for (const key of sources ?? []) { const i = key.indexOf(":"); by.set(key.slice(0, i), [...(by.get(key.slice(0, i)) ?? []), key.slice(i + 1)]); }
  return [...enquiryGroups, ...customerGroups(tiers)].filter(([g]) => by.has(g))
    .map(([g, title, options]) => `${title.replace(/ \(.*\)$/, "")}: ${by.get(g)!.map(v => options.find(o => o[0] === v)?.[1] ?? "(deleted)").join(" or ")}`)
    .concat(by.has("spend") ? [`Spent at least ₹${Number(by.get("spend")![0]).toLocaleString("en-IN")}`] : []).join(" · ");
}

const describe = (l: AudienceList, tiers: Array<{ id: string; label: string }>) => l.kind === "CUSTOM"
  ? [customText(l.sources, tiers), l.scope === "ALL" ? "All categories" : l.category, `last ${periodWords[l.days!] ?? `${l.days} days`}`].join(" · ")
  : l.kind === "LABEL"
  ? [labelInfo[l.label!].word, l.scope === "ALL" ? "All categories" : l.category, `last ${periodWords[l.days!] ?? `${l.days} days`}`].join(" · ")
  : l.kind === "TIER" ? "Value tier list · from the center's value tiers" : "Buyers by value · from the center's value tiers";

function Audience({ center }: { center: MetaCenter }) {
  const load = useCallback(() => metaGet<AudiencesData>("audiences", { center: center.id }), [center.id]);
  const { data, error, reload } = useView(load);
  const [making, setMaking] = useState<Draft | null>(null);
  const [step, setStep] = useState<Step>("type");
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState("");
  if (error) return <Problem text={error} />;
  if (!data) return <Loading />;

  const flip = async (l: AudienceList, change: { on: boolean; lookalike?: boolean }) => {
    setBusy(l.id);
    try { await metaPost({ action: "audience_switch", id: l.id, ...change }); toast.success(change.lookalike !== undefined ? "Saved" : change.on ? "Sent to Meta" : "Switched off, emptied in Meta"); await reload(); }
    catch (e) { toast.error(e instanceof Error ? e.message : "Couldn't save."); } finally { setBusy(""); }
  };
  const start = (draft?: Partial<Draft>) => { setMaking({ group: "customers", label: null, categoryId: null, days: 365, ...draft }); setStep(draft?.label ? "details" : "type"); };

  if (making) return <NewAudience center={center} data={data} draft={making} step={step} setDraft={setMaking} setStep={setStep}
    onCancel={() => setMaking(null)} onMade={async () => { setMaking(null); await reload(); }} onLookalike={async l => { await flip(l, { on: l.enabled, lookalike: true }); setMaking(null); }} />;

  const labelled = data.lists.filter(l => l.kind === "LABEL");
  const groups: Array<[string, AudienceList[]]> = [
    ["Customers", labelled.filter(l => labelInfo[l.label!].group === "customers")],
    ["Engaged audiences", labelled.filter(l => labelInfo[l.label!].group === "engaged")],
  ];
  const lookalikes = labelled.filter(l => l.lookalike);
  const customs = data.lists.filter(l => l.kind === "CUSTOM");
  const others = data.lists.filter(l => l.kind === "TIER" || l.kind === "VALUE");
  // Quick adds: the all-categories General customers list, and High value for each category that hasn't got one.
  const has = (label: MetaLabel, categoryId: string | null) => labelled.some(l => l.label === label && l.categoryId === categoryId && (categoryId ? l.scope === "CATEGORY" : l.scope === "ALL"));
  const suggested = data.admin ? [
    ...(has("GENERAL_CUSTOMERS", null) ? [] : [{ text: "General customers · All categories", draft: { label: "GENERAL_CUSTOMERS" as MetaLabel, categoryId: null } }]),
    ...(data.tiers >= 2 ? data.categories.filter(c => !has("HIGH_VALUE_CUSTOMERS", c.id)).map(c => ({ text: `High value · ${c.name}`, draft: { label: "HIGH_VALUE_CUSTOMERS" as MetaLabel, categoryId: c.id } })) : []),
  ] : [];
  const opened = data.lists.find(l => l.id === open);

  const row = (l: AudienceList) => <li key={l.id} className="flex items-center gap-3 py-3.5">
    <button type="button" onClick={() => setOpen(l.id)} className="min-w-0 flex-1 rounded-lg text-left hover:opacity-80">
      <span className="block truncate font-bold text-ink">{l.name}</span>
      <span className="block truncate text-sm text-slate-600">{describe(l, data.tierList)}</span>
      <span className="block text-sm font-semibold">{l.sent.toLocaleString("en-IN")} {l.sent === 1 ? "person" : "people"}{l.enabled && l.kind !== "CUSTOM" && l.sent < data.minimum ? <span className="font-normal text-slate-500"> · Meta needs {data.minimum} to show ads</span> : null}</span>
    </button>
    {l.kind === "CUSTOM" && <span className={cn("hidden shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold md:inline", l.label ? "bg-brand-soft text-brand-text" : "bg-amber-50 text-amber-800")}>{l.label ? "Target" : "Exclude"}</span>}
    <span className={cn("hidden shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold sm:inline", listStatus(l).tone)}>{listStatus(l).text}</span>
    {l.kind === "LABEL" || l.kind === "CUSTOM"
      ? <Switch on={l.enabled} label={`${l.name}: send to Meta`} busy={busy === l.id} onChange={on => void flip(l, { on })} />
      : <span className={cn("shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold sm:hidden", listStatus(l).tone)}>{listStatus(l).text}</span>}
  </li>;

  return <div className="space-y-4">
    {!data.ready && <p className="rounded-2xl bg-amber-50 p-4 text-sm text-amber-900">Nothing goes to Meta from this center yet, so audiences can&apos;t be sent.
      {data.admin ? <> Switch on Send results to Meta in <Link href={`/setup/centers/${center.id}?tab=meta`} className="font-semibold underline">the center&apos;s Meta Ads settings</Link>.</> : " Ask an administrator to switch it on."}</p>}
    <Card className="sm:p-6">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="mr-auto font-serif text-3xl text-ink">Audiences</h3>
        <Button variant="outline" disabled={busy === "update"} className="h-11 rounded-xl" onClick={async () => {
          setBusy("update");
          try { await metaPost({ action: "audiences_update", centerId: center.id }); toast.success("Audiences updated"); await reload(); } catch (e) { toast.error(e instanceof Error ? e.message : "Couldn't update."); } finally { setBusy(""); }
        }}><RefreshCw className={cn(busy === "update" && "animate-spin")} /><span className="hidden sm:inline">{busy === "update" ? "Updating…" : "Update now"}</span></Button>
        {data.admin && <Button className="h-11 rounded-xl px-4 font-semibold" onClick={() => start()}><Plus />New audience</Button>}
      </div>
      {suggested.length > 0 && <div className="mt-4 rounded-xl bg-brand-softer p-3">
        <p className="text-sm font-semibold text-brand-text">Quick add</p>
        <div className="mt-2 flex flex-wrap gap-2">{suggested.map(s => <button key={s.text} type="button" onClick={() => start({ group: "customers", ...s.draft })}
          className="flex h-10 items-center gap-1.5 rounded-full border border-brand-line bg-surface px-3 text-sm font-medium text-brand-text hover:bg-brand-soft"><Plus className="size-4" aria-hidden />{s.text}</button>)}</div>
      </div>}
      {groups.map(([title, list]) => <section key={title} className="mt-5">
        <h4 className="border-b pb-2 text-sm font-semibold text-slate-500">{title}</h4>
        {list.length ? <ul className="divide-y">{list.map(row)}</ul>
          : <p className="py-3 text-sm text-slate-500">None yet.{data.admin ? " Use New audience to make one." : ""}</p>}
      </section>)}
      <section className="mt-5">
        <h4 className="border-b pb-2 text-sm font-semibold text-slate-500">Lookalikes</h4>
        {lookalikes.length ? <ul className="divide-y">{lookalikes.map(l => <li key={l.id} className="flex items-center gap-3 py-3.5">
          <span className="min-w-0 flex-1"><span className="block truncate font-bold text-ink">{l.name} · Lookalike 1%</span>
            <span className="block text-sm text-slate-600">{l.lookalikeMade ? "Made in Meta. Choose the country on the ad set in Ads Manager."
              : l.lookalikeNote ? `Not made yet. Meta said: ${l.lookalikeNote}` : `Made once the list has ${data.minimum} people (now ${l.sent.toLocaleString("en-IN")}).`}</span></span>
          <span className={cn("shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold", l.lookalikeMade ? "bg-emerald-50 text-emerald-800" : "bg-slate-100 text-slate-600")}>{l.lookalikeMade ? "Made" : "Waiting"}</span>
        </li>)}</ul> : <p className="py-3 text-sm text-slate-500">None yet. Lookalikes find new people similar to one of your lists.</p>}
      </section>
      <section className="mt-5">
        <div className="flex items-center gap-2 border-b pb-2"><h4 className="text-sm font-semibold text-slate-500">Custom audiences</h4>
          <span className="text-xs text-slate-500">Your own mix of enquiry and customer data</span></div>
        {customs.length ? <ul className="divide-y">{customs.map(row)}</ul>
          : <p className="py-3 text-sm text-slate-500">None yet. For example Hot leads in one category to target, or Lost and Couldn&apos;t connect to leave out.{data.admin ? " Use New audience → Custom." : ""}</p>}
      </section>
      {others.length > 0 && <section className="mt-5">
        <h4 className="border-b pb-2 text-sm font-semibold text-slate-500">Other audiences</h4>
        <ul className="divide-y">{others.map(row)}</ul>
        {data.admin && <p className="pt-2 text-xs text-slate-500">Value-tier lists are switched in <Link href={`/setup/centers/${center.id}`} className="font-medium text-brand-text underline">the center&apos;s settings</Link>.</p>}
      </section>}
    </Card>
    <p className="px-2 text-center text-xs text-slate-500">Only scrambled phone numbers go to Meta, with each list&apos;s name and label. Names, addresses and items bought stay in the app. People marked do-not-contact or kept out of Meta Ads are never sent.</p>
    {opened && <Sheet title={opened.name} onClose={() => setOpen(null)}>
      <div className="space-y-4">
        <p className={cn("inline-block rounded-full px-3 py-1 text-sm font-semibold", listStatus(opened).tone)}>{listStatus(opened).text}</p>
        {opened.failed && opened.note && <p className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">Meta said: {opened.note}</p>}
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
          {opened.kind === "LABEL" && <><dt className="text-slate-500">Meta label</dt><dd>{labelInfo[opened.label!].word}</dd>
            <dt className="text-slate-500">Who is in it</dt><dd>{labelInfo[opened.label!].rule}</dd>
            <dt className="text-slate-500">Category</dt><dd>{opened.scope === "ALL" ? "All categories" : opened.category}</dd>
            <dt className="text-slate-500">Period</dt><dd>Last {periodWords[opened.days!] ?? `${opened.days} days`}</dd></>}
          {opened.kind === "CUSTOM" && <><dt className="text-slate-500">Use</dt><dd>{opened.label ? `Target · Meta label ${labelInfo[opened.label].word}` : "Exclude · no Meta label (Other in Ads Manager)"}</dd>
            <dt className="text-slate-500">Who is in it</dt><dd>{customText(opened.sources, data.tierList)}</dd>
            <dt className="text-slate-500">Category</dt><dd>{opened.scope === "ALL" ? "All categories" : opened.category}</dd>
            <dt className="text-slate-500">Period</dt><dd>Last {periodWords[opened.days!] ?? `${opened.days} days`}</dd></>}
          <dt className="text-slate-500">In Meta</dt><dd>{opened.sent.toLocaleString("en-IN")} {opened.sent === 1 ? "person" : "people"}</dd>
          <dt className="text-slate-500">Updated</dt><dd>{when(opened.syncedAt)}</dd>
        </dl>
        {opened.kind === "CUSTOM" && !opened.label && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900"><span className="font-semibold">To leave these people out:</span> in Ads Manager, open the ad set → Audience → Custom audiences → Exclude, and choose “{opened.name}”.</p>}
        <p className="text-xs text-slate-500">Kept up to date by the app each day and when you tap Update now. Switching off empties it in Meta.</p>
        {data.admin && opened.kind === "LABEL" && <div className="flex items-center justify-between gap-3 rounded-xl border p-3">
          <span className="text-sm"><span className="block font-semibold">Lookalike 1%</span><span className="text-slate-600">New people similar to this list, made once it has {data.minimum}.</span></span>
          <Switch on={opened.lookalike} label="Make a Lookalike" busy={busy === opened.id} onChange={lookalike => void flip(opened, { on: opened.enabled, lookalike })} />
        </div>}
        {data.admin && (opened.kind === "LABEL" || opened.kind === "CUSTOM") && <Button variant="outline" disabled={busy === "delete"} className="h-11 w-full rounded-xl text-rose-700" onClick={async () => {
          if (!window.confirm(`Delete "${opened.name}"? It is deleted in Meta too${opened.lookalikeMade ? ", with its Lookalike" : ""}. Adverts using it stop reaching these people.`)) return;
          setBusy("delete");
          try { await metaPost({ action: "audience_delete", id: opened.id }); toast.success("Deleted"); setOpen(null); await reload(); } catch (e) { toast.error(e instanceof Error ? e.message : "Couldn't delete."); } finally { setBusy(""); }
        }}><Trash2 />Delete audience</Button>}
      </div>
    </Sheet>}
  </div>;
}

function NewAudience({ center, data, draft, step, setDraft, setStep, onCancel, onMade, onLookalike }: {
  center: MetaCenter; data: AudiencesData; draft: Draft; step: Step;
  setDraft: (d: Draft) => void; setStep: (s: Step) => void; onCancel: () => void; onMade: () => Promise<void>; onLookalike: (l: AudienceList) => Promise<void>;
}) {
  // The live count: once per choice, a moment after the last change. Kept with the choice it is for.
  const countKey = `${draft.label}:${draft.categoryId ?? ""}:${draft.days}`;
  const [counted, setCounted] = useState<{ key: string; count?: number; error?: string } | null>(null);
  const count = counted?.key === countKey ? counted.count ?? null : null;
  const countError = counted?.key === countKey ? counted.error ?? "" : "";
  const [name, setName] = useState<string | null>(null);
  const [lookalike, setLookalike] = useState(false);
  const [on, setOn] = useState(data.ready);
  const [busy, setBusy] = useState(false);
  const category = data.categories.find(c => c.id === draft.categoryId);
  const autoName = draft.label ? `${center.name} · ${category?.name ?? "All"} · ${labelInfo[draft.label].word}` : "";
  useEffect(() => {
    if (step !== "details" || !draft.label) return;
    const key = `${draft.label}:${draft.categoryId ?? ""}:${draft.days}`;
    const t = setTimeout(() => metaGet<{ count: number }>("audience_count", { center: center.id, label: draft.label!, category: draft.categoryId ?? undefined, period: draft.days })
      .then(r => setCounted({ key, count: r.count }), e => setCounted({ key, error: e instanceof Error ? e.message : "Couldn't count." })), 300);
    return () => clearTimeout(t);
  }, [step, center.id, draft.label, draft.categoryId, draft.days]);

  if (step === "custom") return <CustomAudience center={center} data={data} onBack={() => setStep("type")} onMade={onMade} />;
  const back = () => step === "details" ? setStep("label") : step === "type" ? onCancel() : setStep("type");
  const choice = (key: string, title: string, text: string, onClick: () => void, disabled?: string) => <button key={key} type="button" onClick={onClick} disabled={Boolean(disabled)}
    className="min-h-24 rounded-2xl border bg-surface p-4 text-left hover:border-brand hover:bg-brand-softer disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:border-border disabled:hover:bg-surface sm:p-5">
    <span className="block text-lg font-bold text-ink">{title}</span><span className="mt-0.5 block text-sm text-slate-600">{disabled ?? text}</span></button>;

  return <div className="space-y-4">
    <Card className="sm:p-6">
      <button type="button" onClick={back} className="-ml-2 flex h-10 items-center gap-1.5 rounded-lg px-2 font-semibold text-brand-text hover:bg-brand-softer"><ArrowLeft className="size-5" aria-hidden />{step === "type" ? "Audiences" : "Back"}</button>
      {step === "type" && <>
        <h3 className="mt-3 text-2xl font-extrabold tracking-tight text-ink">What type of audience?</h3>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {choice("customers", "Customers", "People who bought from this center", () => { setDraft({ ...draft, group: "customers", label: null }); setStep("label"); })}
          {choice("engaged", "Engaged audience", "People who enquired and did not buy", () => { setDraft({ ...draft, group: "engaged", label: null }); setStep("label"); })}
          {choice("lookalike", "Lookalike", "New people similar to one of your lists", () => setStep("lookalike"))}
          {choice("custom", "Custom", "Your own mix from enquiries and customers, to target or to exclude", () => setStep("custom"))}
        </div>
      </>}
      {step === "label" && <>
        <h3 className="mt-3 text-2xl font-extrabold tracking-tight text-ink">{draft.group === "customers" ? "Which customers?" : "Which enquiries?"}</h3>
        <p className="mt-1 text-sm text-slate-600">Each choice is one of Meta&apos;s labels, so Ads Manager files the list under {draft.group === "customers" ? "Customers" : "Engaged audiences"} and value rules can bid on it.</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {(Object.entries(labelInfo) as Array<[MetaLabel, typeof labelInfo[MetaLabel]]>).filter(([, i]) => i.group === draft.group).map(([key, i]) =>
            choice(key, i.word, i.rule, () => { setDraft({ ...draft, label: key }); setStep("details"); }, i.tiers && data.tiers < 2 ? "Needs at least two value tiers. Set them in the center's Details tab." : undefined))}
        </div>
      </>}
      {step === "lookalike" && <>
        <h3 className="mt-3 text-2xl font-extrabold tracking-tight text-ink">A Lookalike of which list?</h3>
        <p className="mt-1 text-sm text-slate-600">Meta finds new people similar to the list (1%, the closest match). It is made once the list has {data.minimum} people.</p>
        {data.lists.filter(l => l.kind === "LABEL" && !l.lookalike).length
          ? <ul className="mt-4 divide-y rounded-2xl border">{data.lists.filter(l => l.kind === "LABEL" && !l.lookalike).map(l => <li key={l.id} className="flex items-center gap-3 p-3">
            <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{l.name}</span><span className="text-sm text-slate-600">{l.sent.toLocaleString("en-IN")} people</span></span>
            <Button variant="outline" className="h-10 rounded-xl" onClick={() => void onLookalike(l)}>Make Lookalike</Button></li>)}</ul>
          : <p className="mt-4 rounded-xl border border-dashed p-4 text-sm text-slate-600">Make a Customers or Engaged audience first.</p>}
      </>}
      {step === "details" && draft.label && <form className="mt-3 space-y-5" onSubmit={async e => {
        e.preventDefault();
        setBusy(true);
        try {
          await metaPost({ action: "audience_create", centerId: center.id, label: draft.label, categoryId: draft.categoryId, days: draft.days, name: (name ?? autoName).trim(), on, lookalike });
          toast.success(on ? "Made and sent to Meta" : "Made"); await onMade();
        } catch (err) { toast.error(err instanceof Error ? err.message : "Couldn't make it."); } finally { setBusy(false); }
      }}>
        <div>
          <h3 className="text-2xl font-extrabold tracking-tight text-ink">{labelInfo[draft.label].word}</h3>
          <p className="text-sm text-slate-600">{labelInfo[draft.label].rule}.</p>
        </div>
        <fieldset>
          <legend className="text-sm font-semibold">Category</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {[{ id: null as string | null, name: "All categories" }, ...data.categories].map(c => <button key={c.id ?? "all"} type="button" role="radio" aria-checked={draft.categoryId === c.id} onClick={() => setDraft({ ...draft, categoryId: c.id })}
              className={cn("h-11 rounded-full border px-4 text-sm font-medium", draft.categoryId === c.id ? "border-brand bg-brand-soft text-brand-text" : "bg-surface text-slate-700 hover:bg-brand-softer")}>{c.name}</button>)}
          </div>
        </fieldset>
        <div>
          <p className="text-sm font-semibold">Period</p>
          <div className="mt-2 overflow-x-auto"><Segmented label="Period" value={draft.days} onChange={days => setDraft({ ...draft, days })} options={data.periods.map(d => [d, periodWords[d] ?? `${d} days`] as [number, string])} /></div>
        </div>
        <p className="rounded-xl bg-slate-50 p-3 text-sm" role="status">{countError ? <span className="text-rose-700">{countError}</span>
          : count === null ? "Counting…" : <><span className="text-lg font-bold tabular-nums">{count.toLocaleString("en-IN")}</span> {count === 1 ? "person" : "people"} today{count < data.minimum ? <span className="text-slate-600"> · Meta needs {data.minimum} before it shows ads to a list</span> : null}</>}</p>
        <label className="block"><span className="text-sm font-semibold">Name in Meta</span>
          <Input value={name ?? autoName} maxLength={80} onChange={e => setName(e.target.value)} className="mt-1.5 h-11 text-base sm:text-sm" /></label>
        <div className="space-y-2">
          <label className="flex items-center justify-between gap-3 rounded-xl border p-3"><span className="text-sm"><span className="block font-semibold">Send to Meta now</span><span className="text-slate-600">{data.ready ? "Kept up to date each day." : "Switch on Send results to Meta in the center's settings first."}</span></span>
            <Switch on={on} label="Send to Meta now" onChange={next => setOn(next && data.ready)} /></label>
          <label className="flex items-center justify-between gap-3 rounded-xl border p-3"><span className="text-sm"><span className="block font-semibold">Also make a Lookalike 1%</span><span className="text-slate-600">Once the list has {data.minimum} people.</span></span>
            <Switch on={lookalike} label="Also make a Lookalike" onChange={setLookalike} /></label>
        </div>
        <Button type="submit" disabled={busy} className="h-12 w-full rounded-xl text-base font-semibold sm:w-auto sm:px-8">{busy ? "Making…" : "Make audience"}</Button>
      </form>}
    </Card>
  </div>;
}

/** New audience → Custom (design option A): Target or Exclude, then ticks from enquiries and from customers, with a count beside each. */
function CustomAudience({ center, data, onBack, onMade }: { center: MetaCenter; data: AudiencesData; onBack: () => void; onMade: () => Promise<void> }) {
  const [use, setUse] = useState<"target" | "exclude">("target");
  const [picked, setPicked] = useState<MetaLabel | null>(null);
  const [ticks, setTicks] = useState<string[]>([]);
  const [spend, setSpend] = useState("");
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [days, setDays] = useState(365);
  const [name, setName] = useState<string | null>(null);
  const [on, setOn] = useState(data.ready);
  const [busy, setBusy] = useState(false);
  const spendKey = /^\d{1,9}$/.test(spend) && Number(spend) > 0 ? `spend:${Number(spend)}` : null;
  const sources = [...ticks, ...(spendKey ? [spendKey] : [])].sort();
  const customerTicked = sources.some(k => /^(tier|times|recent|spend):/.test(k));
  // Target: one of Meta's labels; until one is picked, the one that fits (customers or leads).
  const label: MetaLabel | null = use === "exclude" ? null : picked ?? (customerTicked ? "GENERAL_CUSTOMERS" : "QUALIFIED_LEADS");
  // One count request per choice, a moment after the last tick: each tick's own count and the total for all of them.
  const countKey = `${categoryId ?? ""}:${days}:${sources.join(",")}`;
  const [counted, setCounted] = useState<{ key: string; each?: Record<string, number>; total?: number; error?: string } | null>(null);
  const fresh = counted?.key === countKey;
  useEffect(() => {
    const t = setTimeout(() => metaGet<{ each: Record<string, number>; total: number }>("custom_count", { center: center.id, sources: sources.join(","), category: categoryId ?? undefined, period: days })
      .then(r => setCounted({ key: countKey, each: r.each, total: r.total }), e => setCounted({ key: countKey, error: e instanceof Error ? e.message : "Couldn't count." })), 350);
    return () => clearTimeout(t);
    // countKey carries the ticks, category and period.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [center.id, countKey]);
  const each = counted?.each ?? {};
  const category = data.categories.find(c => c.id === categoryId);
  const autoName = `${center.name} · ${use === "exclude" ? "Exclude" : labelInfo[label!].word} · ${category?.name ?? "All"} · Custom`.slice(0, 80);
  const tick = (k: string, yes: boolean) => setTicks(now => yes ? [...now, k] : now.filter(x => x !== k));
  const block = (title: string, groups: TickGroup[], extra?: React.ReactNode) => <section className="rounded-2xl border p-3 sm:p-4">
    <h4 className="font-bold text-ink">{title}</h4>
    {groups.filter(([, , options]) => options.length).map(([g, groupTitle, options]) => <fieldset key={g} className="mt-3">
      <legend className="text-sm font-semibold text-slate-500">{groupTitle}</legend>
      {options.map(([v, word]) => { const k = `${g}:${v}`; return <label key={k} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-1 hover:bg-brand-softer">
        <input type="checkbox" checked={ticks.includes(k)} onChange={e => tick(k, e.target.checked)} className="size-5 shrink-0 accent-[var(--color-brand)]" />
        <span className="flex-1 text-sm font-medium">{word}</span>
        <span className={cn("text-sm tabular-nums", fresh ? "text-slate-600" : "text-slate-300")}>{k in each ? each[k].toLocaleString("en-IN") : "–"}</span>
      </label>; })}
    </fieldset>)}
    {extra}
  </section>;

  return <div className="space-y-4">
    <Card className="sm:p-6">
      <button type="button" onClick={onBack} className="-ml-2 flex h-10 items-center gap-1.5 rounded-lg px-2 font-semibold text-brand-text hover:bg-brand-softer"><ArrowLeft className="size-5" aria-hidden />Back</button>
      <form className="mt-3 space-y-5" onSubmit={async e => {
        e.preventDefault();
        if (!sources.length) { toast.error("Tick at least one option."); return; }
        if (spend && !spendKey) { toast.error("Spent at least should be a whole number of rupees."); return; }
        setBusy(true);
        try {
          await metaPost({ action: "custom_create", centerId: center.id, sources, categoryId, days, name: (name ?? autoName).trim(), on, label });
          toast.success(on ? "Made and sent to Meta" : "Made"); await onMade();
        } catch (err) { toast.error(err instanceof Error ? err.message : "Couldn't make it."); } finally { setBusy(false); }
      }}>
        <div>
          <h3 className="text-2xl font-extrabold tracking-tight text-ink">Custom audience</h3>
          <p className="text-sm text-slate-600">Tick what the people should have in the enquiry module and the customer data. Within a group, any tick counts; each group you tick must hold. Tick in both blocks and a person must be in both.</p>
        </div>
        <div>
          <p className="text-sm font-semibold">Use it to</p>
          <div className="mt-2"><Segmented label="Use it to" value={use} onChange={setUse} options={[["target", "Target"], ["exclude", "Exclude"]]} /></div>
          {use === "target" ? <div className="mt-3">
            <p className="text-sm text-slate-600">Meta label, so Ads Manager files it and value rules can use it:</p>
            <div className="mt-2 flex flex-wrap gap-2">{(Object.keys(labelInfo) as MetaLabel[]).map(k => <button key={k} type="button" role="radio" aria-checked={label === k} onClick={() => setPicked(k)}
              className={cn("h-10 rounded-full border px-3.5 text-sm font-medium", label === k ? "border-brand bg-brand-soft text-brand-text" : "bg-surface text-slate-700 hover:bg-brand-softer")}>{labelInfo[k].word}</button>)}</div>
          </div> : <p className="mt-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">Sent with no Meta label, so it sits under Other. In Ads Manager add it under Exclude on the ad set, and these people stop seeing that advert.</p>}
        </div>
        <fieldset>
          <legend className="text-sm font-semibold">Category</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {[{ id: null as string | null, name: "All categories" }, ...data.categories].map(c => <button key={c.id ?? "all"} type="button" role="radio" aria-checked={categoryId === c.id} onClick={() => setCategoryId(c.id)}
              className={cn("h-11 rounded-full border px-4 text-sm font-medium", categoryId === c.id ? "border-brand bg-brand-soft text-brand-text" : "bg-surface text-slate-700 hover:bg-brand-softer")}>{c.name}</button>)}
          </div>
        </fieldset>
        <div>
          <p className="text-sm font-semibold">Enquired or bought in the last</p>
          <div className="mt-2 overflow-x-auto"><Segmented label="Period" value={days} onChange={setDays} options={data.periods.map(d => [d, periodWords[d] ?? `${d} days`] as [number, string])} /></div>
        </div>
        <div className="grid items-start gap-3 lg:grid-cols-2">
          {block("From enquiries", enquiryGroups)}
          {block("From customers", customerGroups(data.tierList), <label className="mt-3 block"><span className="text-sm font-semibold text-slate-500">Spent at least in the period (₹)</span>
            <Input inputMode="numeric" value={spend} onChange={e => setSpend(e.target.value.replace(/\D/g, "").slice(0, 9))} placeholder="5000" className="mt-1.5 h-11 text-base sm:text-sm" /></label>)}
        </div>
        <p className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] rounded-xl border bg-surface p-3 text-sm shadow-sm md:bottom-2" role="status">{!sources.length ? "Tick at least one option."
          : fresh && counted?.error ? <span className="text-rose-700">{counted.error}</span>
          : !fresh ? "Counting…" : <><span className="text-lg font-bold tabular-nums">{(counted?.total ?? 0).toLocaleString("en-IN")}</span> {counted?.total === 1 ? "person matches" : "people match"} today{use === "target" && (counted?.total ?? 0) < data.minimum ? <span className="text-slate-600"> · Meta needs {data.minimum} before it shows ads to a list</span> : null}</>}</p>
        <label className="block"><span className="text-sm font-semibold">Name in Meta</span>
          <Input value={name ?? autoName} maxLength={80} onChange={e => setName(e.target.value)} className="mt-1.5 h-11 text-base sm:text-sm" /></label>
        <label className="flex items-center justify-between gap-3 rounded-xl border p-3"><span className="text-sm"><span className="block font-semibold">Send to Meta now</span><span className="text-slate-600">{data.ready ? "Kept up to date each day." : "Switch on Send results to Meta in the center's settings first."}</span></span>
          <Switch on={on} label="Send to Meta now" onChange={next => setOn(next && data.ready)} /></label>
        <Button type="submit" disabled={busy || !sources.length} className="h-12 w-full rounded-xl text-base font-semibold sm:w-auto sm:px-8">{busy ? "Making…" : "Make custom audience"}</Button>
      </form>
    </Card>
  </div>;
}
