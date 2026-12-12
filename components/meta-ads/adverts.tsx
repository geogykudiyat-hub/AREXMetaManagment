"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronRight, Trophy } from "lucide-react";
import { toast } from "sonner";
import { DateField } from "@/components/ui/date-field";
import { Button } from "@/components/ui/button";
import { ago, metaGet, metaPost } from "@/components/meta-ads/shared";
import { enough, goalWord, judge, withTax, type AdviceKind, type Best, type CampaignRow, type Goal, type Node } from "@/lib/meta-advice";
import { cn } from "@/lib/utils";

/**
 * Meta Ads → By Advert (design option C, 12 Dec 2026): spend, GST and total for the dates; the best campaign and ad;
 * what to change; then campaigns > ad sets > ads. The server sends one small tree (lib/meta-adverts.ts); opening a
 * campaign and switching Active / All make no request. The advice is our own (lib/meta-advice.ts), not Meta's.
 */

type Data = { ready: false } | {
  ready: true; admin: boolean; account: string; currency: string; timezone: string; shared: string[]; since: string; until: string; today: string; before: { since: string; until: string } | null;
  unread: number; pending: number; problem: string | null; fetchedAt: string | null; tax: { percent: number; included: boolean; invoice: string | null }; campaigns: CampaignRow[];
};
type Ask = { period: string; since?: string; until?: string };
const periodWords: Array<[string, string]> = [["today", "Today"], ["yesterday", "Yesterday"], ["7", "Last 7 days"], ["30", "Last 30 days"], ["month", "This month"], ["last_month", "Last month"], ["custom", "Choose dates"]];
const adviceWords: Record<AdviceKind, [string, string]> = {
  stop: ["Stop", "bg-rose-50 text-rose-800"], cut: ["Cut back", "bg-rose-50 text-rose-800"], refresh: ["Refresh the creative", "bg-amber-50 text-amber-900"], replies: ["Look at the replies", "bg-amber-50 text-amber-900"],
  raise: ["Raise by 20%", "bg-emerald-50 text-emerald-800"], copy: ["Make more like it", "bg-emerald-50 text-emerald-800"], keep: ["Keep", "bg-slate-100 text-slate-700"], wait: ["Wait", "bg-slate-100 text-slate-700"],
};
const levelWords = { campaign: "Campaign", adset: "Ad set", ad: "Ad" } as const;
const goals: Goal[] = ["purchases", "leads", "chats", "clicks"];
const whole = (n: number) => Math.round(n).toLocaleString("en-IN");
const dayWords = (day: string, year = false) => new Date(day + "T00:00:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "short", ...(year ? { year: "numeric" } : {}), timeZone: "UTC" });
const rangeWords = (since: string, until: string) => since === until ? dayWords(since, true) : `${dayWords(since, since.slice(0, 4) !== until.slice(0, 4))} to ${dayWords(until, true)}`;

// Kept while the app is open, so the Refresh button (which starts the page afresh) doesn't lose the dates.
let lastAsk: Ask = { period: "30" }, lastActive = true;

export function Adverts({ centerId, refreshKey }: { centerId: string; refreshKey: number }) {
  const [ask, setAsk] = useState<Ask>(lastAsk);
  const [choosing, setChoosing] = useState<{ since: string; until: string } | null>(lastAsk.period === "custom" ? { since: lastAsk.since!, until: lastAsk.until! } : null);
  const [onlyActive, setOnlyActive] = useState(lastActive);
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const fresh = useRef(refreshKey > 0); // only the first reading after the Refresh button asks Meta again

  useEffect(() => {
    let stopped = false;
    const load = async () => {
      setLoading(true); setError("");
      try {
        // A long stretch read for the first time arrives in parts: ask again until no day is left, or no progress is made.
        for (let left = Infinity; ;) {
          const next = await metaGet<Data>("adverts", { center: centerId, ...ask, refresh: fresh.current ? "1" : undefined });
          fresh.current = false;
          if (stopped) return;
          setData(next);
          if (!next.ready || next.problem || !next.pending || next.pending >= left) break;
          left = next.pending;
        }
      } catch (e) { if (!stopped) { setData(null); setError(e instanceof Error ? e.message : "Couldn't load."); } }
      if (!stopped) setLoading(false);
    };
    void load();
    return () => { stopped = true; };
  }, [centerId, ask]);

  const choose = (next: Ask) => { lastAsk = next; setAsk(next); };
  const today = data?.ready ? data.today : undefined;
  const badDates = choosing && (!choosing.since || !choosing.until ? "Choose both days." : choosing.since > choosing.until ? "The first day must come before the last." : "");
  return <div className="space-y-4">
    <div className="flex flex-wrap items-center gap-2">
      <select aria-label="Dates" value={choosing ? "custom" : ask.period} className="h-11 min-w-0 flex-1 rounded-xl border border-input bg-surface px-3 text-base font-medium sm:max-w-52 sm:text-sm"
        onChange={e => {
          if (e.target.value === "custom") setChoosing(data?.ready ? { since: data.since, until: data.until } : { since: "", until: "" });
          else { setChoosing(null); choose({ period: e.target.value }); }
        }}>{periodWords.map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select>
      <div role="radiogroup" aria-label="Campaigns" className="inline-flex rounded-xl bg-slate-100 p-1">
        {([[true, "Active"], [false, "All"]] as const).map(([value, text]) => <button key={text} type="button" role="radio" aria-checked={onlyActive === value} onClick={() => { lastActive = value; setOnlyActive(value); }}
          className={cn("h-9 rounded-lg px-4 text-sm font-medium text-slate-600", onlyActive === value && "bg-surface text-brand-text shadow-sm")}>{text}</button>)}
      </div>
    </div>
    {choosing && <form className="grid grid-cols-2 items-end gap-2 sm:max-w-xl sm:grid-cols-[1fr_1fr_auto]" onSubmit={e => { e.preventDefault(); if (!badDates) choose({ period: "custom", ...choosing }); }}>
      <label className="grid min-w-0 gap-1.5 text-sm font-medium">From<DateField value={choosing.since} max={choosing.until || today} onChange={e => setChoosing({ ...choosing, since: e.target.value })} hint="Pick a date" /></label>
      <label className="grid min-w-0 gap-1.5 text-sm font-medium">To<DateField value={choosing.until} min={choosing.since} max={today} onChange={e => setChoosing({ ...choosing, until: e.target.value })} hint="Pick a date" /></label>
      <Button type="submit" disabled={Boolean(badDates) || loading} className="col-span-2 h-11 rounded-xl sm:col-span-1">Show</Button>
      {badDates && <p className="col-span-full text-sm text-rose-700">{badDates}</p>}
    </form>}
    {error && <Note tone="bad">{error}</Note>}
    {!data ? !error && <Waiting /> : !data.ready ? <p className="rounded-2xl border border-dashed p-6 text-center text-sm text-slate-600">This center&apos;s ad account isn&apos;t set up yet, so Meta&apos;s figures can&apos;t be read.</p>
    : <div aria-busy={loading} className={cn("transition-opacity", loading && "opacity-60")}><Figures data={data} loading={loading} onlyActive={onlyActive} centerId={centerId}
        onGoal={(id, goal) => setData({ ...data, campaigns: data.campaigns.map(c => c.id === id ? { ...c, goal } : c) })} /></div>}
  </div>;
}

const Note = ({ tone, children }: { tone: "bad" | "wait"; children: React.ReactNode }) =>
  <p role={tone === "bad" ? "alert" : "status"} className={cn("rounded-xl border p-3 text-sm", tone === "bad" ? "border-rose-200 bg-rose-50 text-rose-800" : "border-amber-200 bg-amber-50 text-amber-900")}>{children}</p>;
const Waiting = () => <div role="status" aria-label="Reading the figures from Meta" className="space-y-4"><div className="h-24 animate-pulse rounded-2xl bg-slate-100" /><div className="h-40 animate-pulse rounded-2xl bg-slate-100" /><div className="h-64 animate-pulse rounded-2xl bg-slate-100" /></div>;
const Tag = ({ className, children }: { className?: string; children: React.ReactNode }) => <span className={cn("inline-block rounded-full px-2.5 py-1 text-xs font-medium whitespace-nowrap", className)}>{children}</span>;

type Money = (n: number) => string;

function Figures({ data, loading, onlyActive, centerId, onGoal }: { data: Extract<Data, { ready: true }>; loading: boolean; onlyActive: boolean; centerId: string; onGoal: (id: string, goal: Goal | null) => void }) {
  const money = useMemo<Money>(() => {
    const big = new Intl.NumberFormat("en-IN", { style: "currency", currency: data.currency, maximumFractionDigits: 0 }), small = new Intl.NumberFormat("en-IN", { style: "currency", currency: data.currency, maximumFractionDigits: 2 });
    return n => (n !== 0 && Math.abs(n) < 20 ? small : big).format(n); // a chat can cost less than a rupee or two
  }, [data.currency]);
  const tax = useCallback((spend: number) => withTax(spend, data.tax.percent, data.tax.included), [data.tax]);
  const view = useMemo(() => judge(data.campaigns, onlyActive, money), [data.campaigns, onlyActive, money]);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [allChanges, setAllChanges] = useState(false);
  const toggle = (id: string) => setOpen(now => { const next = new Set(now); if (!next.delete(id)) next.add(id); return next; });
  // From "What to change" to the same line in the tree.
  const show = (id: string) => {
    for (const c of view.campaigns) for (const s of c.children) if (s.id === id || s.children.some(a => a.id === id)) setOpen(now => new Set([...now, c.id, s.id]));
    setTimeout(() => document.getElementById(`advert-${id}`)?.scrollIntoView({ behavior: "smooth", block: "center" }), 60);
  };
  const total = tax(view.total[0]), changes = allChanges ? view.changes : view.changes.slice(0, 5);
  const results = goals.map(g => [g, view.total[{ clicks: 2, chats: 3, leads: 4, purchases: 5 }[g]]] as const).filter(([, n]) => n > 0);

  return <div className="space-y-4">
    <p className="text-sm text-slate-600">{rangeWords(data.since, data.until)} · {data.account}{data.shared.length ? ` (shared with ${data.shared.join(", ")}, so these are their adverts too)` : ""} · days in {data.timezone.replace(/_/g, " ")} time{data.fetchedAt ? ` · updated ${ago(data.fetchedAt)}` : ""}</p>
    {data.problem && <Note tone="bad">{data.problem} These are the figures saved earlier.</Note>}
    {data.unread > 0 && <Note tone="wait">{loading ? "Still reading" : "Not read from Meta yet"}: {data.unread} {data.unread === 1 ? "day" : "days"} of these dates. The totals are not complete.</Note>}

    <section aria-label="Spend" className="rounded-2xl border bg-surface p-4 sm:p-5">
      <dl className="grid grid-cols-2 gap-x-3 gap-y-4 sm:grid-cols-3">
        <Amount label="Ad spend" value={money(total.net)} />
        <Amount label={`GST ${data.tax.percent}%`} value={money(total.tax)} />
        <Amount label="Total cost" value={money(total.total)} strong className="col-span-2 border-t pt-3 sm:col-span-1 sm:border-t-0 sm:pt-0" />
      </dl>
      <p className="mt-3 text-xs text-slate-500">{onlyActive ? `Active campaigns only (${view.activeCount} of ${view.allCount})` : `All ${view.allCount} campaigns`}. GST is calculated{data.tax.invoice ? ` at the rate on Meta's invoice of ${dayWords(data.tax.invoice, true)}` : " at your saved rate, not read from a Meta bill"}{data.tax.included ? ", and taken out of Meta's spend" : ""}.</p>
      {results.length > 0 && <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">{results.map(([g, n]) => <span key={g}><b className="tabular-nums">{whole(n)}</b> {goalWord[g][n === 1 ? 0 : 1]}</span>)}{view.total[6] > 0 && <span><b className="tabular-nums">{money(view.total[6])}</b> purchase value</span>}</p>}
    </section>

    {view.campaigns.length === 0 ? <p className="rounded-2xl border border-dashed p-6 text-center text-sm text-slate-600">{onlyActive && view.allCount ? "No campaign is active. Choose All to see the others." : "No campaigns in these dates."}</p> : <>
      <BestCards best={view.best} money={money} show={show} />

      <section className="rounded-2xl border bg-surface p-4 sm:p-5">
        <h2 className="text-lg font-bold">What to change</h2>
        <p className="text-sm text-slate-600">Worked out here from cost and results, not from Meta&apos;s recommendations. Nothing is changed in Meta.</p>
        {view.move && <p className="mt-3 rounded-xl bg-brand-softer p-3 text-sm text-brand-text">Move budget from <b>{view.move.from}</b> to <b>{view.move.to}</b>.</p>}
        {changes.length ? <ul className="mt-2 divide-y">{changes.map(c => <li key={c.node.id}>
          <button type="button" onClick={() => show(c.node.id)} className="flex w-full flex-col items-start gap-1.5 rounded-lg py-3 text-left hover:bg-slate-50 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
            <span className="min-w-0"><span className="block font-semibold break-words">{c.node.name || levelWords[c.node.level]}</span><span className="block text-xs break-words text-slate-500">{levelWords[c.node.level]}{c.path && ` in ${c.path}`}</span><span className="mt-1 block text-sm text-slate-700">{c.advice.why}</span></span>
            <Tag className={adviceWords[c.advice.kind][1]}>{adviceWords[c.advice.kind][0]}</Tag>
          </button></li>)}</ul>
        : <p className="mt-3 text-sm text-slate-600">Nothing to change for these dates. Anything marked Wait needs more results first.</p>}
        {view.changes.length > 5 && <Button variant="outline" className="mt-2 h-11 rounded-xl" onClick={() => setAllChanges(!allChanges)}>{allChanges ? "Show fewer" : `Show all ${view.changes.length}`}</Button>}
      </section>

      <section className="@container overflow-hidden rounded-2xl border bg-surface">
        <h2 className="px-4 pt-4 text-lg font-bold sm:px-5">Campaigns</h2>
        <div aria-hidden className={cn("hidden px-5 pt-3 pb-2 text-xs text-slate-500 @2xl:grid", columns)}><span>Name</span><span className="text-right">Spend</span><span className="text-right">GST</span><span className="text-right">Total</span><span className="text-right">Results</span><span className="text-right">Cost each</span><span className="text-right">Advice</span></div>
        <ul className="divide-y border-t">{view.campaigns.map(c => <Line key={c.id} node={c} depth={0} open={open} toggle={toggle} money={money} tax={tax} gst={data.tax.percent} extra={data.admin ? <GoalPicker centerId={centerId} id={c.id} value={data.campaigns.find(x => x.id === c.id)?.goal ?? null} judged={c.goal} onGoal={onGoal} /> : null} />)}</ul>
      </section>
      <p className="text-xs text-slate-500">{data.before ? `Arrows compare cost with ${rangeWords(data.before.since, data.before.until)}. ` : ""}Meta can add results for up to 28 days after a click, so recent costs may still fall. Purchases are only those Meta could match to an ad.</p>
    </>}
  </div>;
}

const Amount = ({ label, value, strong, className }: { label: string; value: string; strong?: boolean; className?: string }) =>
  <div className={cn("min-w-0", className)}><dt className="text-sm text-slate-600">{label}</dt><dd className={cn("mt-0.5 text-2xl font-bold break-words tabular-nums", strong && "text-brand-text")}>{value}</dd></div>;

const costWords = (n: Node, money: Money) => n.roas !== null ? `${n.roas.toFixed(1)} back for each 1 spent, ${whole(n.results)} ${goalWord[n.goal][1]}` : `${whole(n.results)} ${goalWord[n.goal][1]} at ${money(n.cost ?? 0)} each`;

/** The best campaign, the best ad in it and the best ad of all, for each kind of result the campaigns are judged on. */
function BestCards({ best, money, show }: { best: Best[]; money: Money; show: (id: string) => void }) {
  const cards: Array<{ title: string; node: Node; under: string }> = [], missing: string[] = [];
  for (const b of best) {
    const [, many] = goalWord[b.goal], forWhat = best.length > 1 ? ` for ${many}` : "", same = b.ad && b.adInside?.id === b.ad.node.id;
    if (b.campaign) cards.push({ title: `Best campaign${forWhat}`, node: b.campaign, under: "" });
    else missing.push(b.compared < 2 ? `Only one campaign is judged on ${many}, so there is none to compare it with.` : `No campaign has ${enough} ${many} yet, so it is too early to name the best${forWhat}.`);
    if (b.adInside) cards.push({ title: same ? `Best ad${forWhat}` : "Best ad in that campaign", node: b.adInside, under: `In ${b.campaign!.name}` });
    if (b.ad && !same) cards.push({ title: `Best ad${forWhat}`, node: b.ad.node, under: `In ${b.ad.campaign}` });
  }
  return <section aria-label="Best performing" className="space-y-2">
    {cards.length > 0 && <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{cards.map(c => <button key={c.title + c.node.id} type="button" onClick={() => show(c.node.id)} className="flex min-w-0 flex-col items-start rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-left text-emerald-950">
      <span className="flex items-center gap-1.5 text-sm font-medium text-emerald-800"><Trophy className="size-4 shrink-0" aria-hidden />{c.title}</span>
      <span className="mt-1 block max-w-full text-lg font-bold break-words">{c.node.name}</span>
      {c.under && <span className="block max-w-full text-xs break-words text-emerald-800">{c.under}</span>}
      <span className="mt-1 block text-sm tabular-nums">{costWords(c.node, money)}</span>
    </button>)}</div>}
    {missing.map(text => <p key={text} className="text-sm text-slate-600">{text}</p>)}
  </section>;
}

const columns = "@2xl:grid-cols-[minmax(0,1fr)_4.75rem_4.25rem_5rem_5rem_4rem_7.5rem] @2xl:gap-2 @4xl:grid-cols-[minmax(0,1fr)_5.5rem_5rem_5.5rem_5.5rem_5.5rem_9.5rem] @4xl:gap-3";

/** One campaign, ad set or ad: a row on laptops, a small card on phones. Opening it shows what is inside. */
function Line({ node, depth, open, toggle, money, tax, gst, extra }: { node: Node; depth: number; open: Set<string>; toggle: (id: string) => void; money: Money; tax: (spend: number) => ReturnType<typeof withTax>; gst: number; extra?: React.ReactNode }) {
  const opened = open.has(node.id), t = tax(node.now[0]), [one, many] = goalWord[node.goal];
  const change = node.change !== null && Math.abs(node.change) >= 0.05 ? node.change : null;
  const advice = node.advice ? adviceWords[node.advice.kind] : null;
  const figure = (label: string, value: React.ReactNode, className?: string) => <span className={cn("min-w-0 @2xl:text-right", className)}><span className="block text-xs text-slate-500 @2xl:hidden">{label}</span><span className="text-sm tabular-nums">{value}</span></span>;
  return <li id={`advert-${node.id}`} className={cn(depth === 1 && "bg-slate-50/60", depth === 2 && "bg-slate-50")}>
    <button type="button" aria-expanded={opened} onClick={() => toggle(node.id)} style={{ paddingLeft: `${1 + depth * 0.75}rem` }}
      className={cn("grid w-full grid-cols-3 gap-x-3 gap-y-2 py-3 pr-4 text-left hover:bg-brand-softer @2xl:items-center @2xl:pr-5", columns)}>
      <span className="col-span-3 flex min-w-0 items-start gap-2 @2xl:col-span-1">
        {opened ? <ChevronDown className="mt-0.5 size-4 shrink-0 text-slate-400" aria-hidden /> : <ChevronRight className="mt-0.5 size-4 shrink-0 text-slate-400" aria-hidden />}
        <span className="min-w-0">
          <span className={cn("text-sm break-words", depth < 2 ? "font-semibold" : "font-medium")}>{node.name || levelWords[node.level]}</span>
          {node.best && <span className="ml-1.5 inline-flex items-center gap-1 align-middle text-xs font-medium whitespace-nowrap text-emerald-700"><Trophy className="size-3.5" aria-hidden />{node.level === "campaign" ? "Best" : "Best ad here"}</span>}
          <span className="block text-xs text-slate-500">{levelWords[node.level]} · <span className={node.active ? "text-emerald-700" : ""}>{node.state}</span></span>
        </span>
      </span>
      {figure("Spend", money(t.net))}
      {figure(`GST ${gst}%`, money(t.tax))}
      {figure("Total", money(t.total), "font-semibold")}
      {figure("Results", `${whole(node.results)} ${node.results === 1 ? one : many}`)}
      {figure("Cost each", <>{node.cost === null ? "–" : money(node.cost)}{change !== null && <span className={cn("block text-xs", change > 0 ? "text-rose-700" : "text-emerald-700")}>{change > 0 ? "▲" : "▼"} {Math.round(Math.abs(change) * 100)}%<span className="sr-only"> {change > 0 ? "dearer" : "cheaper"} than before</span></span>}</>)}
      <span className="min-w-0 @2xl:text-right">{advice && <><span className="block text-xs text-slate-500 @2xl:hidden">Advice</span><span className={cn("inline-block rounded-lg px-2 py-0.5 text-xs font-medium", advice[1])}>{advice[0]}</span></>}</span>
    </button>
    {opened && <div>
      <div className="space-y-3 pr-4 pb-3 text-sm" style={{ paddingLeft: `${2.5 + depth * 0.75}rem` }}>
        {node.advice && <p className="text-slate-700">{node.advice.why}</p>}
        {node.level === "ad" && <Detail node={node} money={money} />}
        {extra}
      </div>
      {node.children.length > 0 ? <ul className="divide-y border-t">{node.children.map(n => <Line key={n.id} node={n} depth={depth + 1} open={open} toggle={toggle} money={money} tax={tax} gst={gst} />)}</ul>
      : node.level !== "ad" && <p className="px-10 pb-4 text-sm text-slate-500">Nothing inside spent money in these dates.</p>}
    </div>}
  </li>;
}

function Detail({ node, money }: { node: Node; money: Money }) {
  const [spend, views, clicks, chats, leads, purchases, value] = node.now;
  const rows: Array<[string, string]> = [["Times shown", whole(views)], ["Link clicks", whole(clicks)], ["Click rate", views ? `${(clicks / views * 100).toFixed(2)}%` : "–"], ["Cost per click", clicks ? money(spend / clicks) : "–"], ["Chats", whole(chats)], ["Leads", whole(leads)], ["Purchases", whole(purchases)], ["Purchase value", money(value)]];
  return <dl className="grid grid-cols-2 gap-x-4 gap-y-2 @lg:grid-cols-4">{rows.map(([label, text]) => <div key={label}><dt className="text-xs text-slate-500">{label}</dt><dd className="font-medium tabular-nums">{text}</dd></div>)}</dl>;
}

function GoalPicker({ centerId, id, value, judged, onGoal }: { centerId: string; id: string; value: Goal | null; judged: Goal; onGoal: (id: string, goal: Goal | null) => void }) {
  const [busy, setBusy] = useState(false);
  return <label className="flex flex-wrap items-center gap-2 text-sm text-slate-600">Judge this campaign on
    <select value={value ?? ""} disabled={busy} className="h-11 rounded-xl border border-input bg-surface px-3 text-base text-foreground sm:text-sm" onChange={async e => {
      const goal = (e.target.value || null) as Goal | null;
      setBusy(true);
      try { await metaPost({ action: "advert_goal", centerId, campaignId: id, goal }); onGoal(id, goal); } catch (err) { toast.error(err instanceof Error ? err.message : "Couldn't save."); } finally { setBusy(false); }
    }}>
      <option value="">Its aim in Meta{value ? "" : ` (${goalWord[judged][1]})`}</option>
      {goals.map(g => <option key={g} value={g}>{goalWord[g][1][0].toUpperCase() + goalWord[g][1].slice(1)}</option>)}
    </select></label>;
}
