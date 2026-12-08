"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowRight, Check, CircleAlert, Download, Minus, RefreshCw, Search } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet } from "@/components/ui/sheet";
import {
  ago, metaGet, metaPost, money, rupeesOf, stageWords, statusTone, statusWords, when, type MetaCenter, type Store,
} from "@/components/meta-ads/shared";
import { ActiveChips, ChoiceChips, FilterGroup, FiltersButton, type ActiveFilter } from "@/components/filters";
import { cn } from "@/lib/utils";

/**
 * Meta Ads (design option A): a center picker at the top, then Flow, Report, By Advert or Audience for that center.
 * Set-up lives in each center's page (Institutions Setup). Managers see their own centers' Flow, Report and By Advert;
 * Audience is for administrators. Phone: one column, tabs in the header. Tablet: two columns. Laptop: the full flow.
 */
export type MetaView = "flow" | "report" | "adverts" | "audience";

/* ---------------------------------------------------------------- the center picker, shared by the four pages */

let centersRequest: Promise<{ admin: boolean; centers: MetaCenter[] }> | null = null;
const loadCenters = (fresh = false) => { if (fresh) centersRequest = null; return (centersRequest ??= metaGet<{ admin: boolean; centers: MetaCenter[] }>("centers").catch(e => { centersRequest = null; throw e; })); };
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
  const center = data?.centers.find(c => c.id === picked) ?? data?.centers[0];
  const choose = (id: string) => { localStorage.setItem(pickedKey, id); setPicked(id); };
  return { data, error, center, choose };
}

export function MetaAdsScreen({ view }: { view: MetaView }) {
  const { data, error, center, choose } = useCenters();
  const [version, setVersion] = useState(0);
  const refresh = () => { void loadCenters(true); setVersion(v => v + 1); };

  if (error) return <main className="mx-auto w-full max-w-6xl px-4 py-5 sm:px-6"><p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</p></main>;
  if (!data) return <main className="mx-auto w-full max-w-6xl px-4 py-5 sm:px-6"><div className="h-11 w-64 animate-pulse rounded-xl bg-slate-100" /><div className="mt-4 h-72 animate-pulse rounded-2xl bg-slate-100" /></main>;
  if (!center) return <main className="mx-auto w-full max-w-xl px-4 py-12 text-center sm:px-6">
    <p className="font-semibold">No centers yet</p>
    <p className="mt-1 text-sm text-slate-600">{data.admin ? "Add a center in Institutions Setup, then link it to a Meta ad account in its Meta Ads tab." : "You don't manage a center yet."}</p>
  </main>;

  return <main className="mx-auto w-full max-w-6xl px-4 py-5 sm:px-6 lg:py-8">
    <div className="flex flex-wrap items-center gap-2">
      <label className="w-full sm:w-auto">
        <span className="sr-only">Center</span>
        <select value={center.id} onChange={e => choose(e.target.value)} className="h-11 w-full rounded-xl border border-input bg-surface pl-3 text-base font-medium sm:w-80 sm:text-sm">
          {data.centers.map(c => <option key={c.id} value={c.id}>{c.name}{new Set(data.centers.map(x => x.institution)).size > 1 ? ` · ${c.institution}` : ""}</option>)}
        </select>
      </label>
      <span className={cn("rounded-full px-2.5 py-1 text-xs font-medium", center.state === "on" ? "bg-emerald-50 text-emerald-800" : center.state === "off" ? "bg-amber-50 text-amber-900" : "bg-slate-100 text-slate-600")}>
        {center.state === "on" ? `Sending · ${center.account}` : center.state === "off" ? `Switched off · ${center.account}` : center.account ? `${center.account} · not set up` : "No ad account"}
      </span>
      <Button variant="outline" className="ml-auto h-11 rounded-xl" onClick={refresh} aria-label="Refresh"><RefreshCw /><span className="hidden sm:inline">Refresh</span></Button>
    </div>
    <div className="mt-5" key={`${center.id}:${version}`}>
      {view === "flow" && <Flow centerId={center.id} />}
      {view === "report" && <Report centerId={center.id} />}
      {view === "adverts" && <Adverts centerId={center.id} refreshKey={version} />}
      {view === "audience" && (data.admin ? <Audience centerId={center.id} /> : <p className="text-sm text-slate-600">The audience is for administrators.</p>)}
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
  account: null | { name: string; adAccount: string | null; state: string; lastSent: string | null; audienceAt: string | null };
  figures: { first: number; repeat: number; accepted: number; waiting: number; held: number; refused: number };
  issues: Array<{ text: string; action: "report" | "setup" | "audience" | "none" }>;
  checks: Array<{ label: string; ok: boolean; optional?: boolean }>;
};

function Wire({ on }: { on: boolean }) {
  // Across on a laptop, down on phones and tablets.
  return <div aria-hidden className="flex items-center justify-center lg:px-1">
    <div className="relative h-10 w-1 lg:h-1 lg:w-full">
      <span className={cn("absolute inset-0 rounded-full", on ? "bg-brand-line" : "bg-slate-200")} />
      {on && <span className="meta-dot-y absolute left-1/2 size-2 -translate-x-1/2 rounded-full bg-brand lg:hidden" />}
      {on && <span className="meta-dot-x absolute top-1/2 hidden size-2 -translate-y-1/2 rounded-full bg-brand lg:block" />}
    </div>
  </div>;
}

function Flow({ centerId }: { centerId: string }) {
  const load = useCallback(() => metaGet<FlowData>("flow", { center: centerId }), [centerId]);
  const { data, error } = useView(load);
  if (error) return <Problem text={error} />;
  if (!data) return <Loading />;
  const f = data.figures;
  const band = data.band === "off" ? { tone: "bg-slate-100 text-slate-700", text: "Nothing is being sent to Meta" }
    : data.band === "attention" ? { tone: "bg-amber-50 text-amber-900", text: `Sending is working. ${data.attention} ${data.attention === 1 ? "thing needs" : "things need"} a look.` }
    : { tone: "bg-emerald-50 text-emerald-800", text: "Everything is working" };
  const chip = (label: string, n: number, tone: string) => <span className={cn("rounded-full px-2.5 py-1 text-xs font-medium", n ? tone : "bg-slate-100 text-slate-500")}>{n.toLocaleString("en-IN")} {label}</span>;

  return <div className="space-y-5">
    <p className={cn("rounded-xl px-4 py-3 text-sm font-semibold", band.tone)} role="status">{band.text}</p>
    <div className="grid items-stretch lg:grid-cols-[minmax(0,1fr)_3rem_minmax(0,1.2fr)_3rem_minmax(0,1fr)]">
      <Card>
        <p className="text-sm text-slate-500">Last 24 hours, from this app</p>
        <dl className="mt-3 space-y-3">
          {([["first", stageWords.first_order], ["repeat", stageWords.repeat_order]] as const).map(([k, label]) => <div key={k} className="flex items-baseline justify-between gap-3">
            <dt className="text-sm">{label}</dt><dd className="text-2xl font-bold tabular-nums">{f[k]}</dd></div>)}
        </dl>
        <p className="mt-3 text-xs text-slate-500">Both sent as Purchase</p>
      </Card>
      <Wire on={data.sending} />
      <Card className={cn(data.sending && "border-brand-line")}>
        <p className={cn("font-bold", data.sending ? "text-brand-text" : "text-slate-600")}>{data.sending ? "Sending now" : "Not sending"}</p>
        <p className="mt-1 text-sm text-slate-600">Removes names and order details, then sends each result once.</p>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {chip("accepted in 24 h", f.accepted, "bg-emerald-50 text-emerald-800")}{chip("waiting", f.waiting, "bg-sky-50 text-sky-800")}
          {chip("on hold", f.held, "bg-amber-50 text-amber-900")}{chip("refused", f.refused, "bg-rose-50 text-rose-800")}
        </div>
      </Card>
      <Wire on={data.sending} />
      <Link href="/meta-ads/report" className="block rounded-2xl border bg-surface p-4 hover:bg-brand-softer sm:p-5">
        <p className="text-sm text-slate-500">Meta ad account</p>
        <p className="mt-1 truncate font-bold">{data.account?.name ?? "Not linked"}</p>
        {data.account?.adAccount && <p className="truncate text-sm text-slate-500">{data.account.adAccount}</p>}
        <p className="mt-2 text-sm">Last purchase sent: <span className="font-medium">{ago(data.account?.lastSent)}</span></p>
        <p className="text-sm">Audience updated: <span className="font-medium">{ago(data.account?.audienceAt)}</span></p>
        <span className={cn("mt-3 inline-block rounded-full px-2.5 py-1 text-xs font-medium", data.sending ? "bg-emerald-50 text-emerald-800" : data.account?.state === "Switched off" ? "bg-amber-50 text-amber-900" : "bg-slate-100 text-slate-600")}>{data.account?.state ?? "Not set up"}</span>
      </Link>
    </div>

    <div className="grid items-start gap-4 md:grid-cols-2">
      <Card>
        <h3 className="font-bold">Needs a look</h3>
        {!data.issues.length ? <p className="mt-2 text-sm text-slate-600">Nothing right now.</p> : <ul className="mt-2 divide-y">
          {data.issues.map(issue => <li key={issue.text} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
            <span className="flex min-w-0 items-start gap-2 text-sm"><CircleAlert className="mt-0.5 size-4 shrink-0 text-amber-700" aria-hidden />{issue.text}</span>
            {issue.action === "report" && <Link href="/meta-ads/report?filter=attention" className="inline-flex h-10 items-center gap-1 rounded-lg px-3 text-sm font-medium text-brand-text hover:bg-brand-softer">See these<ArrowRight className="size-4" aria-hidden /></Link>}
            {issue.action === "setup" && <Link href={`/setup/centers/${data.centerId}?tab=meta`} className="inline-flex h-10 items-center gap-1 rounded-lg px-3 text-sm font-medium text-brand-text hover:bg-brand-softer">Open set-up<ArrowRight className="size-4" aria-hidden /></Link>}
            {issue.action === "audience" && <Link href="/meta-ads/audience" className="inline-flex h-10 items-center gap-1 rounded-lg px-3 text-sm font-medium text-brand-text hover:bg-brand-softer">Open Audience<ArrowRight className="size-4" aria-hidden /></Link>}
          </li>)}
        </ul>}
      </Card>
      <Card>
        <h3 className="font-bold">Checks</h3>
        <ul className="mt-2 space-y-2">
          {data.checks.map(c => <li key={c.label} className="flex items-center gap-2.5 text-sm">
            {c.ok ? <Check className="size-5 shrink-0 text-emerald-600" aria-label="Done" /> : c.optional ? <Minus className="size-5 shrink-0 text-slate-400" aria-label="Not yet" /> : <CircleAlert className="size-5 shrink-0 text-amber-700" aria-label="To do" />}
            <span className={cn(!c.ok && "text-slate-600")}>{c.label}{c.optional && <span className="text-slate-400"> · optional</span>}</span>
          </li>)}
        </ul>
      </Card>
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

/* ---------------------------------------------------------------- Audience (administrators) */

type AudienceData = { ready: false } | { ready: true; store: Store; counts: { all: number; ads: number; accepted: number }; centers: string[]; minimum: number };

function Audience({ centerId }: { centerId: string }) {
  const load = useCallback(() => metaGet<AudienceData>("audience", { center: centerId }), [centerId]);
  const { data, error, reload } = useView(load);
  const [busy, setBusy] = useState("");
  if (error) return <Problem text={error} />;
  if (!data) return <Loading />;
  if (!data.ready) return <p className="rounded-2xl border border-dashed p-6 text-center text-sm text-slate-600">Link this center to an ad account first, in <Link href={`/setup/centers/${centerId}?tab=meta`} className="font-medium text-brand-text underline">its Meta Ads tab</Link>.</p>;
  const s = data.store;
  const size = s.audience_who === "ADS" ? data.counts.ads : data.counts.all;
  const choose = async (who: "ALL" | "ADS") => {
    setBusy(who);
    try { await metaPost({ action: "audience", centerId, on: s.audience_enabled, who, name: s.audience_name }); toast.success("Saved"); await reload(); } catch (e) { toast.error(e instanceof Error ? e.message : "Couldn't save."); } finally { setBusy(""); }
  };
  return <div className="grid items-start gap-4 md:grid-cols-2">
    <Card>
      <h3 className="font-bold">Customer audience</h3>
      <p className="text-sm text-slate-600">{s.audience_name} · for {data.centers.join(", ")}</p>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuemin={0} aria-valuemax={data.minimum} aria-valuenow={Math.min(size, data.minimum)} aria-label="People towards the Lookalike">
        <div className={cn("h-2 rounded-full", size >= data.minimum ? "bg-emerald-500" : "bg-amber-500")} style={{ width: `${Math.min(100, (size / data.minimum) * 100)}%` }} />
      </div>
      <p className="mt-1 text-xs text-slate-500">{size.toLocaleString("en-IN")} {size === 1 ? "person" : "people"}{size < data.minimum ? ` · Meta needs ${data.minimum} for a Lookalike` : ""}</p>
      <fieldset className="mt-4 grid gap-2">
        <legend className="mb-1.5 text-sm font-medium">Who goes in</legend>
        {([["ALL", "All customers", data.counts.all], ["ADS", "Customers who came from adverts", data.counts.ads]] as const).map(([who, label, n]) =>
          <button key={who} type="button" role="radio" aria-checked={s.audience_who === who} disabled={Boolean(busy)} onClick={() => void choose(who)}
            className={cn("flex min-h-12 items-center justify-between gap-3 rounded-xl border px-3 text-left text-sm", s.audience_who === who && "border-brand bg-brand-softer")}>
            <span className="font-medium">{label}</span><span className="tabular-nums text-slate-600">{n.toLocaleString("en-IN")}</span></button>)}
      </fieldset>
      <a href={`/api/meta-ads/download?center=${centerId}`} className="mt-4 inline-flex h-11 items-center gap-2 rounded-xl border px-4 text-sm font-medium hover:bg-brand-softer"><Download className="size-4" aria-hidden />Download the list (CSV)</a>
    </Card>
    <div className="space-y-4">
      <Card>
        <h3 className="font-bold">Kept up to date in Meta</h3>
        {!s.audience_enabled ? <p className="mt-1 text-sm text-slate-600">Switched off. Switch it on in <Link href={`/setup/centers/${centerId}?tab=meta`} className="font-medium text-brand-text underline">set-up</Link>.</p> : <>
          <dl className="mt-2 grid grid-cols-2 gap-y-1 text-sm">
            <dt className="text-slate-500">In Meta now</dt><dd className="font-semibold">{s.audience_count.toLocaleString("en-IN")}</dd>
            <dt className="text-slate-500">Last update</dt><dd>{when(s.audience_synced_at)}</dd>
            <dt className="text-slate-500">Added · removed</dt><dd>{s.audience_added} · {s.audience_removed}</dd>
          </dl>
          {s.audience_failed && s.audience_note && <p className="mt-2 rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{s.audience_note}</p>}
          <Button variant="outline" disabled={Boolean(busy)} className="mt-3 h-11 rounded-xl" onClick={async () => {
            setBusy("update");
            try { await metaPost({ action: "audience_update", centerId }); toast.success("Audience updated"); await reload(); } catch (e) { toast.error(e instanceof Error ? e.message : "Couldn't update."); } finally { setBusy(""); }
          }}><RefreshCw className={cn(busy === "update" && "animate-spin")} />{busy === "update" ? "Updating…" : "Update now"}</Button>
        </>}
      </Card>
      <Card>
        <h3 className="font-bold">Lookalike 1%</h3>
        <p className="mt-1 text-sm text-slate-600">{s.lookalike ? "Made by the app. Choose the country on the ad set in Ads Manager."
          : s.audience_count >= data.minimum ? `Not made yet: the app tries on each run until Meta accepts it.${s.lookalike_note ? ` Meta said: ${s.lookalike_note}` : ""}`
          : `Made by the app once the list in Meta has ${data.minimum} people.`}</p>
      </Card>
      <Card><p className="text-sm text-slate-500">Advert purchases accepted by Meta, last 7 days</p><p className="mt-1 text-2xl font-bold tabular-nums">{data.counts.accepted.toLocaleString("en-IN")}</p></Card>
    </div>
  </div>;
}
