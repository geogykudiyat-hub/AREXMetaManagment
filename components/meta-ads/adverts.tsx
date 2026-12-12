"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ChevronRight, Trophy } from "lucide-react";
import { toast } from "sonner";
import { DateField } from "@/components/ui/date-field";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { ago, metaGet, metaPost } from "@/components/meta-ads/shared";
import { enough, enoughKnown, goalWord, judge, withTax, type AdviceKind, type Best, type CampaignRow, type Goal, type Node, type OurData, type Verdict } from "@/lib/meta-advice";
import { cn } from "@/lib/utils";

/**
 * Meta Ads → By Advert (design option C, 12 Dec 2026): spend, GST and total for the dates; the best campaign and ad;
 * what to change; then a box for each campaign. A campaign's box opens a window with its ad sets, and an ad set's box
 * shows its ads (docs/plan-real-roas.md, box design 2): a window on computers, the whole screen on phones. The server
 * sends one small tree (lib/meta-adverts.ts); opening a box and switching Active / All make no request. ROAS comes from
 * our own enquiries and sales, only for Sales and Engagement campaigns; the advice is ours too (lib/meta-advice.ts).
 */

type Data = { ready: false } | {
  ready: true; admin: boolean; account: string; currency: string; timezone: string; shared: string[]; since: string; until: string; today: string; before: { since: string; until: string } | null;
  unread: number; pending: number; problem: string | null; fetchedAt: string | null; tax: { percent: number; included: boolean; invoice: string | null }; campaigns: CampaignRow[];
  ours: Omit<OurData, "net">;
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
  const view = useMemo(() => judge(data.campaigns, onlyActive, money, { ...data.ours, net: spend => tax(spend).net }), [data.campaigns, data.ours, onlyActive, money, tax]);
  // The open window: a campaign's id, then the ad set's id when one is open in it. mark: the box to point out.
  const [path, setPath] = useState<string[]>([]); const [mark, setMark] = useState("");
  const [allChanges, setAllChanges] = useState(false);
  const close = useCallback(() => { setPath([]); setMark(""); }, []);
  const open = (next: string[], marked = "") => { setPath(next); setMark(marked); };
  // From "What to change" and the best cards to the window that holds it.
  const show = (id: string) => {
    for (const c of view.campaigns) {
      if (c.id === id) return open([id]);
      for (const a of c.children) if (a.id === id) return open([c.id, id]); else if (a.children.some(x => x.id === id)) return open([c.id, a.id], id);
    }
  };
  const campaign = view.campaigns.find(c => c.id === path[0]), adset = campaign?.children.find(a => a.id === path[1]);
  const boxes: BoxShared = { money, tax, gst: data.tax.percent, ours: data.ours };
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
      {results.length > 0 && <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">{results.map(([g, n]) => <span key={g}><b className="tabular-nums">{whole(n)}</b> {goalWord[g][n === 1 ? 0 : 1]}</span>)}{view.total[6] > 0 && <span><b className="tabular-nums">{money(view.total[6])}</b> purchase value</span>} <span className="text-slate-500">from Meta</span></p>}
    </section>

    <OurSales view={view} ours={data.ours} money={money} />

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

      <section aria-labelledby="campaigns">
        <h2 id="campaigns" className="text-lg font-bold">Campaigns</h2>
        <p className="mb-3 text-sm text-slate-600">Open a campaign to see its ad sets, then an ad set to see its ads.</p>
        <ul className="grid items-start gap-3 md:grid-cols-2 2xl:grid-cols-3">{view.campaigns.map(c => <li key={c.id} className="min-w-0"><Box node={c} {...boxes} onOpen={() => open([c.id])} /></li>)}</ul>
      </section>
      <p className="text-xs text-slate-500">{data.before ? `Arrows compare cost with ${rangeWords(data.before.since, data.before.until)}. ` : ""}Meta can add results for up to 28 days after a click, so recent costs may still fall. Meta&apos;s purchases are only those it could match to an ad; they are never added to your own sales.</p>
    </>}
    {campaign && <Inside key={adset?.id ?? campaign.id} node={adset ?? campaign} parent={adset ? campaign : null} mark={mark} boxes={boxes} onOpen={id => open([campaign.id, id])} onBack={() => adset ? open([campaign.id]) : close()} onClose={close}
      extra={!adset && data.admin ? <GoalPicker centerId={centerId} id={campaign.id} value={data.campaigns.find(x => x.id === campaign.id)?.goal ?? null} judged={campaign.goal} onGoal={onGoal} /> : null} />}
  </div>;
}

const Amount = ({ label, value, strong, className }: { label: string; value: string; strong?: boolean; className?: string }) =>
  <div className={cn("min-w-0", className)}><dt className="text-sm text-slate-600">{label}</dt><dd className={cn("mt-0.5 text-2xl font-bold break-words tabular-nums", strong && "text-brand-text")}>{value}</dd></div>;

const costWords = (n: Node, money: Money, real: boolean) => real && n.real !== null && n.ours.sold >= enough ? `ROAS ${n.real.toFixed(1)}, ${whole(n.ours.sold)} sales worth ${money(n.ours.value)}` : n.roas !== null ? `${n.roas.toFixed(1)} back for each 1 spent, ${whole(n.results)} ${goalWord[n.goal][1]}` : `${whole(n.results)} ${goalWord[n.goal][1]} at ${money(n.cost ?? 0)} each`;

/** The best campaign, the best ad in it and the best ad of all, for each kind of result the campaigns are judged on. */
function BestCards({ best, money, show }: { best: Best[]; money: Money; show: (id: string) => void }) {
  const cards: Array<{ title: string; node: Node; under: string; real: boolean }> = [], missing: string[] = [];
  for (const b of best) {
    const many = b.goal === "roas" ? "your own sales" : goalWord[b.goal][1], forWhat = b.goal === "roas" ? " by ROAS" : best.length > 1 ? ` for ${many}` : "", real = b.goal === "roas", same = b.ad && b.adInside?.id === b.ad.node.id;
    if (b.campaign) cards.push({ title: `Best campaign${forWhat}`, node: b.campaign, under: "", real });
    else if (real) missing.push("No campaign with enough sales is making money, so none is named the best by ROAS.");
    else missing.push(b.compared < 2 ? `Only one campaign is judged on ${many}, so there is none to compare it with.` : `No campaign has ${enough} ${many} yet, so it is too early to name the best${forWhat}.`);
    if (b.adInside) cards.push({ title: same ? `Best ad${forWhat}` : "Best ad in that campaign", node: b.adInside, under: `In ${b.campaign!.name}`, real });
    if (b.ad && !same) cards.push({ title: `Best ad${forWhat}`, node: b.ad.node, under: `In ${b.ad.campaign}`, real });
  }
  return <section aria-label="Best performing" className="space-y-2">
    {cards.length > 0 && <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{cards.map(c => <button key={c.title + c.node.id} type="button" onClick={() => show(c.node.id)} className="flex min-w-0 flex-col items-start rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-left text-emerald-950">
      <span className="flex items-center gap-1.5 text-sm font-medium text-emerald-800"><Trophy className="size-4 shrink-0" aria-hidden />{c.title}</span>
      <span className="mt-1 block max-w-full text-lg font-bold break-words">{c.node.name}</span>
      {c.under && <span className="block max-w-full text-xs break-words text-emerald-800">{c.under}</span>}
      <span className="mt-1 block text-sm tabular-nums">{costWords(c.node, money, c.real)}</span>
    </button>)}</div>}
    {missing.map(text => <p key={text} className="text-sm text-slate-600">{text}</p>)}
  </section>;
}

type BoxShared = { money: Money; tax: (spend: number) => ReturnType<typeof withTax>; gst: number; ours: Omit<OurData, "net"> };
const verdictWords: Record<Verdict, [string, string]> = {
  making: ["Making money", "bg-emerald-50 text-emerald-800"], losing: ["Losing money", "bg-rose-50 text-rose-800"], early: ["Too early", "bg-amber-50 text-amber-900"],
  partial: ["Campaigns missing", "bg-amber-50 text-amber-900"], measured: ["", ""], unused: ["ROAS not used", "bg-slate-100 text-slate-700"], unknown: ["", ""],
};
const Stat = ({ label, children }: { label: string; children: React.ReactNode }) => <div className="min-w-0"><dt className="text-xs text-slate-500">{label}</dt><dd className="text-sm font-semibold break-words tabular-nums">{children}</dd></div>;

/** ROAS from our own sales for everything shown, and how much of it is known. */
function OurSales({ view, ours, money }: { view: ReturnType<typeof judge>; ours: Omit<OurData, "net">; money: Money }) {
  const total = view.chosen + ours.unsure, { sales } = view;
  return <section aria-labelledby="our-sales" className="rounded-2xl border bg-surface p-4 sm:p-5">
    <h2 id="our-sales" className="font-bold">Your own sales from these ads</h2>
    {!total ? <p className="mt-1 text-sm text-slate-600">No ad enquiries were added in these dates. When you add an enquiry from an ad, choose its campaign: its sale then counts here.</p> : <>
      <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-4 sm:grid-cols-4">
        <Amount label="Enquiries" value={whole(sales.n)} /><Amount label="Sales" value={whole(sales.sold)} /><Amount label="Sales value" value={money(sales.value)} />
        <Amount label="ROAS" strong value={view.roas === null || !sales.n ? "–" : view.roas.toFixed(1)} />
      </dl>
      <p className="mt-3 text-xs text-slate-500">
        {ours.noRoas === "shared" ? "Other centers use this ad account too, so its spend can't be compared with your centers' sales alone. " : ours.noRoas === "currency" ? "The ad account isn't in rupees, so its spend can't be compared with your sales. "
          : `ROAS counts Sales and Engagement campaigns only${ours.breakEven !== null ? `. You break even at ${ours.breakEven.toFixed(1)}` : ""}${view.roas !== null && sales.sold < enough ? ". Fewer than 10 sales so far, so it is too early to judge" : ""}. `}
        {whole(view.chosen)} of {whole(total)} ad {total === 1 ? "enquiry has" : "enquiries have"} a campaign{view.known < enoughKnown ? ", so the real figures are higher" : ""}. {sales.open > 0 && `${whole(sales.open)} still open, so sales can rise. `}Counted by the day the enquiry was added.
      </p></>}
  </section>;
}

/** One campaign, ad set or ad, all its figures in a box. With onOpen, tapping anywhere on it opens what is inside. */
function Box({ node, money, tax, gst, ours, onOpen, marked }: BoxShared & { node: Node; onOpen?: () => void; marked?: boolean }) {
  const inside = node.children.length, parts = node.level === "campaign" ? ["ad set", "ad sets"] : ["ad", "ads"];
  const body = <>
    <span className="flex items-start justify-between gap-2">
      <span className="min-w-0"><span className="block text-xs text-slate-500">{levelWords[node.level]}</span><span className="block text-base leading-snug font-semibold break-words">{node.name || levelWords[node.level]}</span></span>
      <Tag className={node.active ? "bg-emerald-50 text-emerald-800" : "bg-slate-100 text-slate-700"}>{node.state}</Tag>
    </span>
    {node.best && <span className="mt-1 flex items-center gap-1 text-xs font-medium text-emerald-700"><Trophy className="size-3.5" aria-hidden />{node.level === "campaign" ? "Best campaign" : "Best ad here"}</span>}
    <BoxFigures node={node} money={money} tax={tax} gst={gst} ours={ours} />
  </>;
  const frame = cn("w-full rounded-2xl border bg-surface p-4 text-left", marked && "border-brand ring-2 ring-brand/30");
  if (!onOpen) return <article id={`advert-${node.id}`} aria-label={node.name} className={frame}>{body}
    {node.advice && <p className="mt-3 text-sm text-slate-700">{node.advice.why}</p>}
    <details className="mt-2"><summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium text-brand-text">More from Meta</summary><Detail node={node} money={money} /></details>
  </article>;
  // The button covers the whole box, while its figures stay readable one by one to a screen reader.
  return <article aria-label={node.name} className={cn(frame, "relative hover:border-brand focus-within:border-brand")}>{body}
    <button type="button" onClick={onOpen} className="mt-3 flex w-full items-center justify-between border-t pt-3 text-left text-sm font-medium text-brand-text outline-none after:absolute after:inset-0 after:rounded-2xl focus-visible:after:ring-[3px] focus-visible:after:ring-brand/40">
      <span>{inside ? `Open ${inside} ${parts[inside === 1 ? 0 : 1]}` : "Open"}<span className="sr-only"> in {node.name}</span></span><ChevronRight className="size-4" aria-hidden /></button>
  </article>;
}

/** The big figure (ROAS, or the cost of a result where ROAS isn't used), then spend, results and our sales. */
function BoxFigures({ node, money, tax, gst, ours }: BoxShared & { node: Node }) {
  const t = tax(node.now[0]), advice = node.advice ? adviceWords[node.advice.kind] : null, verdict: [string, string] = node.verdict === "early" && !node.ours.n ? ["No enquiries yet", "bg-slate-100 text-slate-700"] : verdictWords[node.verdict];
  // A sales campaign's purchases in Meta aren't our sales: they are under "More from Meta", and clicks are shown here.
  const goal: Goal = node.goal === "purchases" ? "clicks" : node.goal, [one, many] = goalWord[goal], count = node.now[goalAt[goal]], each = count ? node.now[0] / count : null;
  const change = node.goal === goal && node.change !== null && Math.abs(node.change) >= 0.05 ? node.change : null;
  const withRoas = node.verdict !== "unused" && !ours.noRoas, least = node.real !== null && node.ours.sold > 0 && node.known < enoughKnown;
  return <>
    <span className="mt-3 flex flex-wrap items-end justify-between gap-2">
      {withRoas ? <span><span className="block text-xs text-slate-500">ROAS{least && ", at least"}</span><span className="text-2xl font-bold tabular-nums">{node.real === null || !node.ours.n ? "–" : node.real.toFixed(1)}</span></span>
        : <span><span className="block text-xs text-slate-500">Cost per {one}</span><span className="text-2xl font-bold tabular-nums">{each === null ? "–" : money(each)}</span></span>}
      <span className="flex flex-wrap gap-1.5">{verdict[0] && <Tag className={verdict[1]}>{verdict[0]}</Tag>}{advice && <Tag className={advice[1]}>{advice[0]}</Tag>}</span>
    </span>
    <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2.5 border-t pt-3 min-[360px]:grid-cols-3">
      <Stat label="Ad spend">{money(t.net)}</Stat><Stat label={`GST ${gst}%`}>{money(t.tax)}</Stat><Stat label="Total cost">{money(t.total)}</Stat>
      <Stat label={many[0].toUpperCase() + many.slice(1)}>{whole(count)}</Stat>
      <Stat label={`Per ${one}`}>{each === null ? "–" : money(each)}{change !== null && <span className={cn("block text-xs font-medium", change > 0 ? "text-rose-700" : "text-emerald-700")}>{change > 0 ? "▲" : "▼"} {Math.round(Math.abs(change) * 100)}%<span className="sr-only"> {change > 0 ? "dearer" : "cheaper"} than before</span></span>}</Stat>
      <Stat label="Enquiries">{whole(node.ours.n)}</Stat>
      <Stat label="Sales">{whole(node.ours.sold)}</Stat><Stat label="Sales value">{money(node.ours.value)}</Stat>
      <Stat label="Per sale">{node.ours.sold && !ours.noRoas ? money(t.net / node.ours.sold) : "–"}</Stat>
    </dl>
  </>;
}
const goalAt: Record<Goal, number> = { clicks: 2, chats: 3, leads: 4, purchases: 5 };

/** What is inside a campaign (its ad sets) or an ad set (its ads): a window on computers, the whole screen on phones. */
function Inside({ node, parent, mark, boxes, extra, onOpen, onBack, onClose }: { node: Node; parent: Node | null; mark: string; boxes: BoxShared; extra: React.ReactNode; onOpen: (id: string) => void; onBack: () => void; onClose: () => void }) {
  const adsHere = node.level === "adset";
  useEffect(() => { if (mark) document.getElementById(`advert-${mark}`)?.scrollIntoView({ block: "center" }); }, [mark]);
  return <Sheet title={node.name || levelWords[node.level]} onClose={onClose} className="h-dvh max-h-none rounded-none pt-[max(1.25rem,env(safe-area-inset-top))] sm:h-auto sm:max-h-[92dvh] sm:max-w-4xl sm:rounded-3xl sm:pt-6">
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Button type="button" autoFocus variant="outline" className="h-11 max-w-full rounded-xl" onClick={onBack}><ArrowLeft /> <span className="truncate">{parent ? parent.name || "Campaign" : "Campaigns"}</span></Button>
        <p className="text-sm text-slate-600">{levelWords[node.level]} · <span className={node.active ? "text-emerald-700" : ""}>{node.state}</span></p>
      </div>
      <section aria-label={`All of ${node.name}`} className="rounded-2xl bg-brand-softer p-4">
        <BoxFigures node={node} {...boxes} />
        {node.advice && <p className="mt-3 text-sm text-slate-700">{node.advice.why}</p>}
        <details className="mt-2"><summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium text-brand-text">More from Meta</summary><Detail node={node} money={boxes.money} /></details>
        {extra && <div className="mt-2">{extra}</div>}
      </section>
      <section>
        <h3 className="mb-2 font-bold">{adsHere ? "Ads" : "Ad sets"} ({node.children.length})</h3>
        {node.verdict !== "unused" && node.ours.n > 0 && <NoAd node={node} />}
        {node.children.length ? <ul className="grid items-start gap-3 sm:grid-cols-2">{node.children.map(n => <li key={n.id} className="min-w-0"><Box node={n} {...boxes} marked={n.id === mark} onOpen={adsHere ? undefined : () => onOpen(n.id)} /></li>)}</ul>
          : <p className="text-sm text-slate-600">Nothing inside spent money in these dates.</p>}
      </section>
    </div>
  </Sheet>;
}
/** Enquiries whose ad wasn't chosen count for the campaign but for none of its ad sets. */
function NoAd({ node }: { node: Node }) {
  const missing = node.ours.n - node.children.reduce((t, c) => t + c.ours.n, 0);
  return node.level === "campaign" && missing > 0 ? <p className="mb-3 text-sm text-slate-600">{whole(missing)} of {whole(node.ours.n)} enquiries have no ad recorded, so they aren&apos;t counted in the ad sets below.</p> : null;
}

function Detail({ node, money }: { node: Node; money: Money }) {
  const [spend, views, clicks, chats, leads, purchases, value] = node.now;
  const rows: Array<[string, string]> = [["Times shown", whole(views)], ["Link clicks", whole(clicks)], ["Click rate", views ? `${(clicks / views * 100).toFixed(2)}%` : "–"], ["Cost per click", clicks ? money(spend / clicks) : "–"], ["Chats", whole(chats)], ["Leads", whole(leads)], ["Purchases Meta matched", whole(purchases)], ["Their value", money(value)]];
  return <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-4">{rows.map(([label, text]) => <div key={label} className="min-w-0"><dt className="text-xs text-slate-500">{label}</dt><dd className="font-medium break-words tabular-nums">{text}</dd></div>)}</dl>;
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
