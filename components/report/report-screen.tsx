"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, ChevronRight, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { usePulse } from "@/components/app-shell";
import { EnquiryDetail } from "@/components/enquiries/enquiry-detail";
import { enq, enquiryNo, showPhone, sources, statuses, type Status } from "@/components/enquiries/shared";
import { ActiveChips, FilterGroup, FiltersButton, type ActiveFilter } from "@/components/filters";
import { cn } from "@/lib/utils";

/* ---------------------------------------------------------------- what enquiries.enq_report answers, per part */

type Common = { total: [number, number, number, number]; cantPeople: number };
type Why = Common & {
  steps: number[]; reasons: [string, number][]; details: [string, string, number][]; byCategory: [string, number, Record<string, number>][];
  speed: [number, number, number][]; staff: [string, number, number, number, number, number][];
};
type Products = Common & {
  recorded: [number, number]; missed: number | null;
  rows: [string, number, number, number, number, number, string][];
  cant: [string, string, string, number, number, string | null, string][];
  other: [string, string, number][];
};
type Sources = Common & { rows: [string, number, number, number, number, number, number | null][] };
type False = Common & { types: [string, number][]; staff: [string, number, number][] };
type Parts = { why: Why; products: Products; sources: Sources; false: False };
type Tab = keyof Parts;
type Loaded<T> = { ok: true; value: T } | { ok: false; error: string };

/** The enquiries behind one figure (enquiries.enq_report_rows). */
type Query = { title: string; kind: string; a?: string; b?: string; c?: string };
type RowList = { total: number; rows: [string, number, string | null, string | null, string, Status, string | null, string | null, string, string | null][] };

type Panel = { type: "section"; tab: Tab } | { type: "list"; query: Query } | { type: "enquiry"; id: string };

/* ---------------------------------------------------------------- periods, in India time */

const istOffsetMs = 5.5 * 3600_000;
const dayMs = 86_400_000;
const periods = [
  { key: "7", label: "7 days" }, { key: "30", label: "30 days" }, { key: "90", label: "90 days" },
  { key: "month", label: "This month" }, { key: "last", label: "Last month" },
] as const;
type Period = typeof periods[number]["key"];

function range(period: Period, now = Date.now()) {
  const todayStart = Math.floor((now + istOffsetMs) / dayMs) * dayMs - istOffsetMs;
  const iso = (ms: number) => new Date(ms).toISOString();
  if (period === "month" || period === "last") {
    const ist = new Date(now + istOffsetMs);
    const y = ist.getUTCFullYear(), m = ist.getUTCMonth();
    const start = (month: number) => Date.UTC(y, month, 1) - istOffsetMs;
    return period === "month" ? { from: iso(start(m)), to: iso(todayStart + dayMs) } : { from: iso(start(m - 1)), to: iso(start(m)) };
  }
  return { from: iso(todayStart - (Number(period) - 1) * dayMs), to: iso(todayStart + dayMs) };
}

/* ---------------------------------------------------------------- words */

const stepLabels = ["Asked", "Connected", "Qualified", "Hot lead", "Ordering", "Bought"];
const speedLabels = ["Within 5 min", "5 to 15 min", "15 to 60 min", "Over an hour"];
const tabTitles: Record<Tab, string> = { why: "Why we lose", products: "Products", sources: "Sources", false: "False enquiries" };
const rupees = (n: number) => "₹" + Math.round(n).toLocaleString("en-IN");
const num = (n: number) => n.toLocaleString("en-IN");
const pct = (part: number, whole: number) => whole ? `${Math.round((part / whole) * 100)}%` : "–";
const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" });

/* ---------------------------------------------------------------- the screen */

/** Design option B: one page of summary cards that load as they come into view; a card opens its part, a number its enquiries. */
export function ReportScreen() {
  const { user, staff } = usePulse();
  const admin = user.role === "admin";
  const [period, setPeriod] = useState<Period>("30");
  const [owner, setOwner] = useState("");
  const [source, setSource] = useState("");
  const [data, setData] = useState<Record<string, Loaded<Parts[Tab]>>>({});
  const [stack, setStack] = useState<Panel[]>([]);
  const [refresh, setRefresh] = useState(0);
  const asked = useRef(new Set<string>());

  const filters = { ...range(period), owner: admin && owner ? owner : undefined, source: source || undefined };
  const filterKey = `${period}|${owner}|${source}|${refresh}`;
  const keyFor = (tab: Tab) => `${tab}|${filterKey}`;

  // One request per part and set of filters, made the first time that part is wanted.
  const ensure = useCallback((tab: Tab) => {
    const key = `${tab}|${filterKey}`;
    if (asked.current.has(key)) return;
    asked.current.add(key);
    const [p, o, s] = filterKey.split("|");
    // money: the server turns it off for members.
    enq<Parts[Tab]>("enq_report", { tab, ...range(p as Period), owner: admin && o ? o : undefined, source: s || undefined, money: true })
      .then(value => setData(d => ({ ...d, [key]: { ok: true, value } })),
        error => { asked.current.delete(key); setData(d => ({ ...d, [key]: { ok: false, error: error instanceof Error ? error.message : "Couldn't load." } })); });
  }, [filterKey, admin]);

  const get = <T extends Tab>(tab: T) => data[keyFor(tab)] as Loaded<Parts[T]> | undefined;
  const first = (["why", "products", "sources", "false"] as Tab[]).map(get).find(d => d?.ok);
  const totals = first?.ok ? first.value : null;

  // Each step in or out starts at the top of the page.
  const toTop = () => window.scrollTo({ top: 0 });
  const push = (panel: Panel) => { setStack(s => [...s, panel]); toTop(); };
  const back = () => { setStack(s => s.slice(0, -1)); toTop(); };
  const open = (tab: Tab) => { ensure(tab); setStack([{ type: "section", tab }]); toTop(); };
  const drill = (query: Query) => push({ type: "list", query });
  const top = stack[stack.length - 1];
  const changed = () => setRefresh(r => r + 1);
  // Source and person sit behind the Filters button; the period stays in view.
  const active: ActiveFilter[] = [
    admin && owner ? { key: "owner", label: staff.get(owner) ?? "One person", onClear: () => setOwner("") } : null,
    source ? { key: "source", label: sources[source as keyof typeof sources] ?? source, onClear: () => setSource("") } : null,
  ].filter((x): x is ActiveFilter => Boolean(x));

  return <div className="flex flex-col">

    <div className="mx-auto w-full max-w-7xl flex-1 lg:grid lg:grid-cols-[400px_1fr] lg:gap-6 lg:px-6 lg:py-6">
      <section aria-label="Summary" className={cn("px-4 py-4 sm:px-6 lg:p-0", top && "hidden lg:block")}>
        <div className="flex items-start gap-2">
        {/* Phones: the period as one dropdown, so nothing scrolls sideways; wider screens: the chips. */}
        <label className="min-w-0 flex-1 sm:hidden"><span className="sr-only">Period</span>
          <select value={period} onChange={e => setPeriod(e.target.value as Period)} className="h-11 w-full rounded-xl border border-input bg-surface px-3 text-base font-medium">
            {periods.map(p => <option key={p.key} value={p.key}>{p.label}</option>)}</select></label>
        <div className="hidden min-w-0 flex-1 flex-wrap gap-2 sm:flex" role="group" aria-label="Period">
          {periods.map(p => <button key={p.key} type="button" aria-pressed={period === p.key} onClick={() => setPeriod(p.key)}
            className={cn("h-10 shrink-0 rounded-full border px-4 text-sm font-medium", period === p.key ? "border-brand bg-brand text-white" : "border-border bg-surface text-slate-700 hover:bg-brand-softer")}>{p.label}</button>)}
        </div>
        <FiltersButton compact active={active} onClearAll={() => { setOwner(""); setSource(""); }}>
          {admin && <FilterGroup label="Whose enquiries"><select aria-label="Whose enquiries" value={owner} onChange={e => setOwner(e.target.value)} className="h-11 w-full rounded-xl border bg-surface px-3 text-base sm:text-sm">
            <option value="">Everyone</option>
            {[...staff].sort((a, b) => a[1].localeCompare(b[1])).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select></FilterGroup>}
          <FilterGroup label="Source"><select aria-label="Source" value={source} onChange={e => setSource(e.target.value)} className="h-11 w-full rounded-xl border bg-surface px-3 text-base sm:text-sm">
            <option value="">All sources</option>
            {Object.entries(sources).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select></FilterGroup>
        </FiltersButton>
        <Button variant="outline" size="icon-lg" className="shrink-0 rounded-full" onClick={changed} aria-label="Refresh figures" title="Refresh figures"><RefreshCw /></Button>
        </div>
        <ActiveChips active={active} className="mt-2" />

        <div className="mt-4 rounded-2xl border bg-surface p-4">
          <dl className="grid grid-cols-4 gap-2 text-center">
            {totals
              ? ([["In", totals.total[0]], ["Real", totals.total[0] - totals.total[1]], ["Won", totals.total[3]]] as const).map(([label, n]) =>
                <div key={label}><dd className="text-xl font-bold">{num(n)}</dd><dt className="text-xs text-slate-500">{label}</dt></div>)
                .concat(<div key="rate"><dd className="text-xl font-bold">{pct(totals.total[3], totals.total[0] - totals.total[1])}</dd><dt className="text-xs text-slate-500">Win rate</dt></div>)
              : Array.from({ length: 4 }, (_, i) => <div key={i} className="mx-auto h-11 w-12 animate-pulse rounded-lg bg-slate-100" />)}
          </dl>
          {!admin && <p className="mt-2 text-center text-xs text-slate-500">Your own enquiries</p>}
        </div>

        <div className="mt-3 space-y-3">
          {(["why", "products", "sources", "false"] as Tab[]).map(tab =>
            <SummaryCard key={tab} tab={tab} loaded={get(tab)} active={top?.type === "section" && top.tab === tab || (stack[0]?.type === "section" && stack[0].tab === tab)}
              filterKey={filterKey} ensure={ensure} onOpen={() => open(tab)} admin={admin} />)}
        </div>
      </section>

      <section aria-label="Details" className={cn("min-w-0 lg:p-0", top?.type !== "enquiry" && "px-4 py-4 sm:px-6", !top && "hidden lg:block")}>
        {!top && <div className="flex h-full min-h-80 flex-col items-center justify-center rounded-3xl border border-dashed text-center text-slate-500"><p className="text-sm">Choose a card to see it in full.</p></div>}
        {top?.type === "section" && <SectionPanel tab={top.tab} loaded={get(top.tab)} ensure={ensure} admin={admin} staff={staff} onBack={back} onDrill={drill} />}
        {top?.type === "list" && <ListPanel key={JSON.stringify(top.query) + filterKey} query={top.query} filters={filters} admin={admin} staff={staff} onBack={back} backLabel={stack.length > 1 ? panelTitle(stack[stack.length - 2]) : "Report"} onOpen={id => push({ type: "enquiry", id })} />}
        {top?.type === "enquiry" && <EnquiryDetail key={top.id} id={top.id} user={user} staff={staff} refresh={0} onBack={back} onChanged={changed} backLabel={stack.length > 1 ? panelTitle(stack[stack.length - 2]) : "Report"} />}
      </section>
    </div>
  </div>;
}

const panelTitle = (panel: Panel) => panel.type === "section" ? tabTitles[panel.tab] : panel.type === "list" ? panel.query.title : "Enquiry";

/* ---------------------------------------------------------------- summary cards */

function SummaryCard({ tab, loaded, active, filterKey, ensure, onOpen, admin }: {
  tab: Tab; loaded?: Loaded<Parts[Tab]>; active: boolean; filterKey: string; ensure: (tab: Tab) => void; onOpen: () => void; admin: boolean;
}) {
  const box = useRef<HTMLButtonElement>(null);
  // Loads only once the card is (nearly) on screen; again whenever the filters change.
  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const observer = new IntersectionObserver(entries => { if (entries.some(e => e.isIntersecting)) { ensure(tab); observer.disconnect(); } }, { rootMargin: "120px" });
    observer.observe(element);
    return () => observer.disconnect();
  }, [tab, filterKey, ensure]);

  return <button ref={box} type="button" onClick={onOpen} className={cn("block w-full rounded-2xl border bg-surface p-4 text-left transition-shadow hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40", active && "border-brand ring-2 ring-brand/25")}>
    <div className="flex items-center justify-between gap-2">
      <h2 className="font-semibold">{tab === "products" ? "Couldn't supply" : tab === "sources" ? "Best sources" : tabTitles[tab]}</h2>
      <ChevronRight className="size-5 text-slate-400" aria-hidden />
    </div>
    <div className="mt-2 text-sm">
      {!loaded && <div className="space-y-2" aria-busy="true"><div className="h-4 animate-pulse rounded bg-slate-100" /><div className="h-4 w-2/3 animate-pulse rounded bg-slate-100" /></div>}
      {loaded && !loaded.ok && <p className="text-rose-700">{loaded.error}</p>}
      {loaded?.ok && <Summary tab={tab} value={loaded.value} admin={admin} />}
    </div>
  </button>;
}

function Line({ label, value }: { label: string; value: string }) {
  return <div className="flex justify-between gap-3 py-0.5"><span className="truncate text-slate-600">{label}</span><span className="shrink-0 font-medium">{value}</span></div>;
}

function Summary({ tab, value, admin }: { tab: Tab; value: Parts[Tab]; admin: boolean }) {
  if (tab === "why") {
    const v = value as Why;
    return v.reasons.length ? <>{v.reasons.slice(0, 2).map(([r, n]) => <Line key={r} label={r} value={num(n)} />)}</> : <p className="text-slate-500">No lost enquiries in this period.</p>;
  }
  if (tab === "products") {
    const v = value as Products;
    const lines = v.cant.length ? v.cant.slice(0, 2).map(([name, colour, size, n]) => [[name, colour, size].filter(Boolean).join(" · "), n] as const)
      : v.other.slice(0, 2).map(([name, , n]) => [name, n] as const);
    return <>
      {admin && v.missed ? <p className="mb-1 font-medium text-amber-800">{rupees(v.missed)} missed</p> : null}
      {!v.cant.length && v.cantPeople > 0 && <Line label="People we couldn't supply" value={num(v.cantPeople)} />}
      {!v.cant.length && lines.length > 0 && <p className="mt-1 text-xs text-slate-500">Most asked for</p>}
      {lines.length ? lines.map(([label, n]) => <Line key={label} label={label} value={num(n)} />) : <p className="text-slate-500">No products noted in this period.</p>}
    </>;
  }
  if (tab === "sources") {
    const v = value as Sources;
    const best = [...v.rows].sort((a, b) => b[4] - a[4]).slice(0, 2);
    return best.length ? <>{best.map(([s, , , , w]) => <Line key={s} label={sources[s] ?? s} value={`${num(w)} won`} />)}</> : <p className="text-slate-500">No enquiries in this period.</p>;
  }
  const v = value as False;
  return <>
    <Line label="Not real" value={`${num(v.total[1])} of ${num(v.total[0])}`} />
    {v.types[0] && <Line label={`Mostly: ${v.types[0][0] ?? "Not recorded"}`} value={num(v.types[0][1])} />}
  </>;
}

/* ---------------------------------------------------------------- one part in full */

function Back({ label, onBack }: { label: string; onBack: () => void }) {
  return <Button variant="ghost" className="-ml-3 h-11" onClick={onBack}><ArrowLeft /> {label}</Button>;
}

function Block({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return <section className="rounded-2xl border bg-surface">
    <div className="border-b px-4 py-3"><h3 className="font-semibold">{title}</h3>{hint && <p className="text-sm text-slate-500">{hint}</p>}</div>
    <div className="divide-y">{children}</div>
  </section>;
}

/** A row whose number lists the enquiries behind it. */
function Row({ label, sub, value, extra, bar, onClick }: { label: string; sub?: string; value: string; extra?: string; bar?: number; onClick?: () => void }) {
  const body = <>
    <span className="min-w-0 flex-1">
      <span className="block truncate">{label}</span>
      {sub && <span className="block truncate text-sm text-slate-500">{sub}</span>}
      {bar !== undefined && <span className="mt-1.5 block h-2 rounded-full bg-slate-100"><span className="block h-2 rounded-full bg-brand" style={{ width: `${Math.max(2, Math.min(100, bar))}%` }} /></span>}
    </span>
    {extra !== undefined && <span className="w-12 shrink-0 text-right text-sm text-slate-500">{extra}</span>}
    <span className={cn("shrink-0 font-semibold tabular-nums", onClick && "text-brand-text")}>{value}</span>
    {onClick && <ChevronRight className="size-4 shrink-0 text-slate-400" aria-hidden />}
  </>;
  return onClick
    ? <button type="button" onClick={onClick} className="flex min-h-12 w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-brand-softer focus-visible:bg-brand-softer focus-visible:outline-none">{body}</button>
    : <div className="flex min-h-12 items-center gap-3 px-4 py-2.5">{body}</div>;
}

const Empty = ({ text }: { text: string }) => <p className="px-4 py-3 text-sm text-slate-500">{text}</p>;

function SectionPanel({ tab, loaded, ensure, admin, staff, onBack, onDrill }: {
  tab: Tab; loaded?: Loaded<Parts[Tab]>; ensure: (tab: Tab) => void; admin: boolean; staff: Map<string, string>; onBack: () => void; onDrill: (query: Query) => void;
}) {
  useEffect(() => { ensure(tab); }, [tab, ensure]);
  const name = (id: string) => staff.get(id) ?? "Someone";  // full names in the per-person tables
  return <div className="space-y-3">
    <div className="lg:hidden"><Back label="Report" onBack={onBack} /></div>
    <h1 className="font-display text-2xl font-bold tracking-tight">{tabTitles[tab]}</h1>
    {!loaded && <div className="space-y-3" aria-busy="true">{Array.from({ length: 3 }, (_, i) => <div key={i} className="h-40 animate-pulse rounded-2xl bg-slate-100" />)}</div>}
    {loaded && !loaded.ok && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{loaded.error}</p>}
    {loaded?.ok && tab === "why" && <WhyPart v={loaded.value as Why} name={name} onDrill={onDrill} />}
    {loaded?.ok && tab === "products" && <ProductsPart v={loaded.value as Products} admin={admin} onDrill={onDrill} />}
    {loaded?.ok && tab === "sources" && <SourcesPart v={loaded.value as Sources} admin={admin} onDrill={onDrill} />}
    {loaded?.ok && tab === "false" && <FalsePart v={loaded.value as False} name={name} onDrill={onDrill} />}
  </div>;
}

function WhyPart({ v, name, onDrill }: { v: Why; name: (id: string) => string; onDrill: (q: Query) => void }) {
  const asked = v.steps[0] ?? 0;
  return <>
    <Block title="Where people drop out" hint="Real enquiries only, from first message to a sale.">
      {v.steps.map((n, i) => <Row key={i} label={stepLabels[i]} value={num(n)} extra={i ? pct(n, asked) : ""} bar={asked ? (n / asked) * 100 : 0}
        onClick={n ? () => onDrill({ title: stepLabels[i], kind: "step", a: String(i) }) : undefined} />)}
    </Block>
    <Block title="Lost reasons">
      {v.reasons.length === 0 && <Empty text="No lost enquiries in this period." />}
      {v.reasons.map(([reason, n]) => <div key={reason}>
        <Row label={reason} value={num(n)} onClick={() => onDrill({ title: reason, kind: "reason", a: reason })} />
        {v.details.filter(d => d[0] === reason).map(([, detail, m]) =>
          <div key={detail} className="pl-4"><Row label={detail} value={num(m)} onClick={() => onDrill({ title: `${reason}: ${detail}`, kind: "reason", a: reason, b: detail })} /></div>)}
      </div>)}
    </Block>
    {v.byCategory.length > 0 && <Block title="Lost, by category">
      {v.byCategory.map(([category, n, reasons]) => <Row key={category} label={category} value={num(n)}
        sub={Object.entries(reasons).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([r, m]) => `${r} ${m}`).join(" · ")}
        onClick={() => onDrill({ title: `Lost: ${category}`, kind: "lostCategory", a: category })} />)}
    </Block>}
    <Block title="Reply speed" hint="How quickly the first reply went out, and how many of those bought.">
      {v.speed.length === 0 && <Empty text="No replies recorded yet." />}
      {v.speed.map(([bucket, n, won]) => <Row key={bucket} label={speedLabels[bucket]} sub={`${num(n)} enquiries`} value={`${pct(won, n)} won`} bar={n ? (won / n) * 100 : 0} />)}
    </Block>
    <Block title="By person">
      {v.staff.length === 0 && <Empty text="No enquiries in this period." />}
      {v.staff.map(([id, n, q, w, l, vague]) => <Row key={id} label={name(id)} value={`${num(w)} of ${num(n)} won`}
        sub={`${num(q)} qualified · ${num(l)} lost${vague ? ` · ${num(vague)} without a clear reason` : ""}`} />)}
    </Block>
  </>;
}

function ProductsPart({ v, admin, onDrill }: { v: Products; admin: boolean; onDrill: (q: Query) => void }) {
  return <>
    {v.cantPeople > 0 && <button type="button" onClick={() => onDrill({ title: "Couldn't supply", kind: "anyCant" })}
      className="flex w-full items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-left text-amber-900 hover:bg-amber-100">
      <span>{admin && v.missed ? <span className="block text-lg font-bold">{rupees(v.missed)} missed</span> : null}
        <span className="block text-sm">{num(v.cantPeople)} {v.cantPeople === 1 ? "person" : "people"} wanted something we couldn&apos;t supply</span></span>
      <ChevronRight className="size-5 shrink-0" aria-hidden />
    </button>}
    <p className="text-sm text-slate-500">Products were noted on {num(v.recorded[0])} of {num(v.recorded[1])} enquiries.</p>
    {/* The catalogue blocks need the shop's products; until then everything is typed in by hand. */}
    {(v.cant.length > 0 || v.rows.length > 0) && <Block title="Couldn't supply">
      {v.cant.length === 0 && <Empty text="Nothing from the catalogue went unsupplied." />}
      {v.cant.map(([product, colour, size, n, pieces, why, pid]) => <Row key={`${pid}|${colour}|${size}`} label={product}
        sub={[colour, size, why, pieces ? `${num(pieces)} pieces` : ""].filter(Boolean).join(" · ")} value={num(n)}
        onClick={() => onDrill({ title: `Couldn't supply: ${product}`, kind: "cant", a: pid, b: colour, c: size })} />)}
    </Block>}
    {v.rows.length > 0 && <Block title="Most asked for" hint="People who asked, and how many bought it.">
      {v.rows.length === 0 && <Empty text="No catalogue products noted yet." />}
      {v.rows.map(([product, a, b, c, , , pid]) => <div key={pid}>
        <Row label={product} sub={`${num(b)} bought · ${num(c)} couldn't get it`} value={`${num(a)} asked`} onClick={() => onDrill({ title: product, kind: "product", a: pid })} />
      </div>)}
    </Block>}
    <Block title={v.cant.length || v.rows.length ? "Not in the catalogue" : "Asked for"} hint="Typed in by hand.">
      {v.other.length === 0 && <Empty text="Nothing typed in by hand." />}
      {v.other.map(([product, category, n]) => <Row key={`${product}|${category}`} label={product} sub={category || undefined} value={num(n)}
        onClick={() => onDrill({ title: product, kind: "other", a: product, b: category })} />)}
    </Block>
  </>;
}

function SourcesPart({ v, admin, onDrill }: { v: Sources; admin: boolean; onDrill: (q: Query) => void }) {
  if (!v.rows.length) return <p className="text-sm text-slate-500">No enquiries in this period.</p>;
  return <>{v.rows.map(([source, n, f, q, w, l, value]) => {
    const label = sources[source] ?? source;
    const go = (title: string, b?: string) => () => onDrill({ title: `${label}: ${title}`, kind: "source", a: source, b });
    return <Block key={source} title={label} hint={`${pct(w, n - f)} of real enquiries bought${admin && value ? ` · ${rupees(value)} sold` : ""}`}>
      <Row label="Enquiries" value={num(n)} onClick={go("all")} />
      <Row label="Qualified" value={num(q)} onClick={q ? go("qualified", "QUALIFIED") : undefined} />
      <Row label="Won" value={num(w)} onClick={w ? go("won", "WON") : undefined} />
      <Row label="Lost" value={num(l)} onClick={l ? go("lost", "LOST") : undefined} />
      <Row label="Not real" value={num(f)} onClick={f ? go("not real", "FALSE") : undefined} />
    </Block>;
  })}</>;
}

function FalsePart({ v, name, onDrill }: { v: False; name: (id: string) => string; onDrill: (q: Query) => void }) {
  return <>
    <p className="text-sm text-slate-500">{num(v.total[1])} of {num(v.total[0])} enquiries ({pct(v.total[1], v.total[0])}) weren&apos;t real.</p>
    <Block title="What they were">
      {v.types.length === 0 && <Empty text="None in this period." />}
      {v.types.map(([type, n]) => <Row key={type ?? "none"} label={type ?? "Not recorded"} value={num(n)} onClick={type ? () => onDrill({ title: type, kind: "ftype", a: type }) : undefined} />)}
    </Block>
    <Block title="By person" hint="How many of each person's enquiries weren't real.">
      {v.staff.map(([id, n, f]) => <Row key={id} label={name(id)} value={`${num(f)} of ${num(n)}`} extra={pct(f, n)} />)}
    </Block>
  </>;
}

/* ---------------------------------------------------------------- the enquiries behind a number */

function ListPanel({ query, filters, admin, staff, onBack, backLabel, onOpen }: {
  query: Query; filters: { from: string; to: string; owner?: string; source?: string }; admin: boolean; staff: Map<string, string>;
  onBack: () => void; backLabel: string; onOpen: (id: string) => void;
}) {
  const [list, setList] = useState<RowList | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const fetchPage = useCallback((offset: number) => enq<RowList>("enq_report_rows", { ...filters, kind: query.kind, a: query.a, b: query.b, c: query.c, offset, limit: 50, phones: true }),
    // The panel is remade (by its key) when the query or filters change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []);
  useEffect(() => {
    let live = true;
    fetchPage(0).then(result => { if (live) setList(result); }, e => { if (live) setError(e instanceof Error ? e.message : "Couldn't load."); });
    return () => { live = false; };
  }, [fetchPage]);
  const more = () => {
    if (!list) return;
    setLoading(true);
    fetchPage(list.rows.length).then(result => setList({ total: result.total, rows: [...list.rows, ...result.rows] }), e => setError(e instanceof Error ? e.message : "Couldn't load."))
      .finally(() => setLoading(false));
  };

  return <div className="space-y-3">
    <Back label={backLabel} onBack={onBack} />
    <div><h1 className="font-display text-2xl font-bold tracking-tight">{query.title}</h1>
      {list && <p className="text-sm text-slate-500">{num(list.total)} {list.total === 1 ? "enquiry" : "enquiries"}</p>}</div>
    {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
    {!list && !error && <div className="space-y-2" aria-busy="true">{Array.from({ length: 4 }, (_, i) => <div key={i} className="h-16 animate-pulse rounded-xl bg-slate-100" />)}</div>}
    {list && list.rows.length === 0 && <p className="text-sm text-slate-500">No enquiries.</p>}
    {list && list.rows.length > 0 && <ul className="divide-y rounded-2xl border bg-surface">
      {list.rows.map(([id, no, phone, name, ownerId, status, reason, detail, created, items]) => <li key={id}>
        <button type="button" onClick={() => onOpen(id)} className="flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left hover:bg-brand-softer focus-visible:bg-brand-softer focus-visible:outline-none">
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium">{enquiryNo(no)}{name && <span className="font-normal text-slate-600"> · {name}</span>}</span>
            <span className="block truncate text-sm text-slate-500">{[items, admin ? staff.get(ownerId)?.split(" ")[0] : null, day(created)].filter(Boolean).join(" · ")}</span>
            {(reason || detail) && <span className="block truncate text-sm text-slate-500">{[reason, detail].filter(Boolean).join(": ")}</span>}
            {phone && <span className="block text-sm text-slate-500">{showPhone(phone)}</span>}
          </span>
          <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">{statuses[status] ?? status}</span>
          <ChevronRight className="size-4 shrink-0 text-slate-400" aria-hidden />
        </button>
      </li>)}
    </ul>}
    {list && list.rows.length < list.total && <Button variant="outline" disabled={loading} className="h-11 w-full rounded-xl" onClick={more}><RefreshCw /> Show more</Button>}
  </div>;
}
