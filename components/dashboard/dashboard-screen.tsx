"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ChevronRight, Megaphone, PhoneCall, Plus, Sparkles } from "lucide-react";
import { requestEnquiry, usePulse, type Alert } from "@/components/app-shell";
import { alertKinds } from "@/components/alert-bell";
import { Button } from "@/components/ui/button";
import { NewEnquiry } from "@/components/enquiries/new-enquiry";
import { enquiryNo } from "@/components/enquiries/shared";
import { cn } from "@/lib/utils";
import { LogoTile } from "@/components/brand-logo";
import { logoUrl, useOrg } from "@/components/org/shared";
import type { NextCall, Today, Week, YourCenter } from "@/lib/dashboard";

/**
 * Home, design option A ("Today first"): the next call, today's counts, what needs the person, and their team; below,
 * the last 7 days. Built to use little data: the counts come from the pulse the app already makes every 30 s, the top
 * reloads only when that pulse says something changed, and the 7-day part loads only when scrolled into view (and the
 * browser keeps it 5 minutes).
 */
export function DashboardScreen() {
  const { user, staff, rev, counts, alerts } = usePulse();
  const router = useRouter();
  const admin = user.role === "admin";
  const [today, setToday] = useState<Today | null>(null);
  const [failed, setFailed] = useState(false);
  const [adding, setAdding] = useState(false);

  // Reloaded only when the pulse moves (a few bytes when nothing has changed).
  useEffect(() => {
    if (rev === undefined) return;
    let live = true;
    fetch("/api/dashboard?part=today").then(r => r.ok ? r.json() : Promise.reject(new Error()))
      .then((t: Today) => { if (live) { setToday(t); setFailed(false); } })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [rev]);

  const openEnquiry = (id: string) => { requestEnquiry(id); router.push("/calls"); };
  const first = user.fullName.split(" ")[0];

  return <div className="mx-auto w-full max-w-6xl space-y-4 px-4 py-4 sm:px-6 lg:py-6">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h2 className="text-xl font-semibold">{greeting()}, {first}</h2>
        <p className="text-sm text-slate-500">{todayText()}</p>
      </div>
      <Button size="lg" className="rounded-full bg-brand hover:bg-brand/90" onClick={() => setAdding(true)}><Plus />New enquiry</Button>
    </div>

    {!admin && <YourCenters counts={today?.centers} />}

    <NextCallCard next={today?.next} loading={!today && !failed} onOpen={openEnquiry} />

    <Tiles admin={admin} counts={counts} />

    <div className={cn("grid gap-4", today?.team && "lg:grid-cols-2")}>
      <NeedsYou alerts={alerts} staff={staff} onOpen={openEnquiry} />
      {today?.team && <TeamToday team={today.team} staff={staff} me={String(user.id)} />}
    </div>

    <LastWeek ready={Boolean(today || failed)} userId={user.id} viewKey={user.view ? `${user.view.institutionId ?? "all"}:${user.view.centerId ?? ""}` : "staff"} />

    {failed && <p className="text-sm text-rose-700">Couldn&apos;t load your next call. It will try again shortly.</p>}

    {adding && <NewEnquiry user={user} staff={staff} onClose={() => setAdding(false)}
      onCreated={id => { setAdding(false); toast.success("Enquiry added"); openEnquiry(id); }} onOpen={id => { setAdding(false); openEnquiry(id); }} />}
  </div>;
}

/* ---------------------------------------------------------------- your centers (staff) */

/**
 * Managers and sales staff: the centers they can reach, their role at each, and what is due there (a manager counts the
 * whole center, sales staff their own enquiries). Names and logos come from the org data the app already has; the
 * numbers ride along with "today", so this costs no request of its own.
 */
function YourCenters({ counts }: { counts?: YourCenter[] | null }) {
  const org = useOrg();
  const centers = org?.centers ?? [];
  if (!centers.length) return null;
  const n = (id: string) => counts?.find(c => c[0] === id);
  return <section aria-labelledby="your-centers">
    <p id="your-centers" className="mb-2 text-xs font-semibold tracking-wide text-slate-500 uppercase">{centers.length === 1 ? "Your center" : "Your centers"}</p>
    <ul className={cn("grid gap-3", centers.length > 1 && "sm:grid-cols-2 lg:grid-cols-3")}>
      {centers.map(c => {
        const row = n(c.id);
        return <li key={c.id} className="flex items-center gap-3 rounded-2xl border bg-surface p-3 sm:p-4">
          <LogoTile src={c.logoHash ? logoUrl(c.logoHash, c.id) : null} size={40} label={c.code} />
          <div className="min-w-0 flex-1">
            <p className="truncate font-semibold">{c.name}</p>
            <p className="text-sm text-slate-500">{c.role === "manager" ? "Manager" : "Sales"}</p>
          </div>
          <div className="shrink-0 text-right text-sm" aria-live="polite">
            {!row ? <div className="h-9 w-16 animate-pulse rounded bg-slate-100" /> : <>
              <p><b className="text-lg tabular-nums">{row[1]}</b> <span className="text-slate-500">to call</span></p>
              <p className={row[2] ? "font-medium text-rose-700" : "text-emerald-700"}>{row[2] ? `${row[2]} overdue` : "On track"}</p>
            </>}
          </div>
        </li>;
      })}
    </ul>
  </section>;
}

/* ---------------------------------------------------------------- the next call */

function NextCallCard({ next, loading, onOpen }: { next?: NextCall | null; loading: boolean; onOpen: (id: string) => void }) {
  if (loading) return <div className="h-28 animate-pulse rounded-2xl border bg-surface" aria-busy="true" aria-label="Loading your next call" />;
  if (!next) return <div className="flex items-center gap-3 rounded-2xl border bg-surface p-4">
    <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-emerald-700"><Sparkles className="size-5" aria-hidden /></span>
    <div className="min-w-0 flex-1"><p className="font-semibold">No calls due right now</p><p className="text-sm text-slate-500">New enquiries and follow-ups will show here.</p></div>
    <Link href="/calls" className="hidden h-10 shrink-0 items-center rounded-full border px-4 text-sm font-medium hover:bg-brand-softer sm:flex">Call queue</Link>
  </div>;
  return <section aria-label="Next call" className="rounded-2xl border-2 border-brand/60 bg-surface p-4 sm:p-5">
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1">
        <p className="text-xs font-semibold tracking-wide text-brand-text uppercase">Next call</p>
        <p className="mt-1 truncate text-lg font-semibold">{next.name || enquiryNo(next.no)}</p>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-slate-600">
          <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", next.state === "over" ? "bg-rose-50 text-rose-700" : "bg-amber-50 text-amber-800")}>{why(next)}</span>
          {next.name && <span>{enquiryNo(next.no)}</span>}
          {next.categories.length > 0 && <span className="truncate">{next.categories.slice(0, 2).join(", ")}</span>}
        </p>
      </div>
      <Button size="lg" className="h-12 w-full rounded-full bg-brand text-base hover:bg-brand/90 sm:w-auto sm:px-6" onClick={() => onOpen(next.id)}><PhoneCall />Open and call</Button>
    </div>
  </section>;
}

function why(next: NextCall) {
  if (next.ask) return "Ask why they didn't buy";
  if (next.back) return "Back in stock";
  if (next.fresh) return `New, waiting ${since(next.created_at)}`;
  return next.state === "over" ? "Overdue" : "Due today";
}

/* ---------------------------------------------------------------- the counts (from the pulse) */

function Tiles({ admin, counts }: { admin: boolean; counts?: ReturnType<typeof usePulse>["counts"] }) {
  const tiles: Array<{ label: string; value?: number; href: string; tone?: string }> = [
    { label: "To call today", value: counts?.todo, href: "/calls" },
    { label: "Overdue", value: counts?.over, href: "/calls", tone: counts?.over ? "text-rose-700" : undefined },
    { label: "Waiting for stock", value: counts?.wait, href: "/calls" },
    { label: "Won this week", value: counts?.won, href: "/report", tone: counts?.won ? "text-emerald-700" : undefined },
  ];
  return <section aria-label={admin ? "Everyone's enquiries" : "Your enquiries"}>
    <p className="mb-2 text-xs font-semibold tracking-wide text-slate-500 uppercase">{admin ? "Everyone in this view" : "Yours"}</p>
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
      {tiles.map(t => <Link key={t.label} href={t.href} className="rounded-2xl border bg-surface p-3 hover:bg-brand-softer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40 sm:p-4">
        <p className="text-sm text-slate-500">{t.label}</p>
        {t.value === undefined ? <div className="mt-1 h-8 w-12 animate-pulse rounded bg-slate-100" /> : <p className={cn("mt-0.5 text-2xl font-semibold tabular-nums sm:text-3xl", t.tone)}>{t.value}</p>}
      </Link>)}
    </div>
  </section>;
}

/* ---------------------------------------------------------------- needs you (from the pulse's alerts) */

function NeedsYou({ alerts, staff, onOpen }: { alerts: Alert[]; staff: Map<string, string>; onOpen: (id: string) => void }) {
  const groups = new Map<string, Alert[]>();
  for (const a of alerts) groups.set(a[0], [...(groups.get(a[0]) ?? []), a]);
  const order = Object.keys(alertKinds);
  const list = [...groups].sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]));
  return <section aria-label="Needs you" className="rounded-2xl border bg-surface">
    <h2 className="border-b px-4 py-3 font-semibold">Needs you</h2>
    {list.length === 0 ? <p className="px-4 py-6 text-sm text-slate-500">You&apos;re all caught up.</p>
      : <ul className="divide-y">{list.map(([kind, items]) => {
        const k = alertKinds[kind] ?? { label: kind, dot: "bg-slate-400" };
        const one = items.length === 1 ? items[0] : null;
        const who = one && k.team ? staff.get(one[2])?.split(" ")[0] : undefined;
        return <li key={kind}><button type="button" onClick={() => one ? onOpen(one[3]) : window.dispatchEvent(new Event("open-alerts"))}
          className="flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left hover:bg-brand-softer focus-visible:bg-brand-softer focus-visible:outline-none">
          <span className={cn("size-2.5 shrink-0 rounded-full", k.dot)} aria-hidden />
          <span className="min-w-0 flex-1"><span className="block text-sm font-medium">{k.label}</span>
            <span className="block truncate text-sm text-slate-500">{one ? `${enquiryNo(one[1])}${who ? ` · ${who}` : ""}` : `${items.length} enquiries`}</span></span>
          {!one && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-sm font-semibold tabular-nums">{items.length}</span>}
          <ChevronRight className="size-4 shrink-0 text-slate-400" aria-hidden />
        </button></li>;
      })}</ul>}
  </section>;
}

/* ---------------------------------------------------------------- the team (managers and administrators) */

function TeamToday({ team, staff, me }: { team: Today["team"] & object; staff: Map<string, string>; me: string }) {
  return <section aria-label="Team today" className="rounded-2xl border bg-surface">
    <h2 className="border-b px-4 py-3 font-semibold">Team today</h2>
    {team.length === 0 ? <p className="px-4 py-6 text-sm text-slate-500">No one has calls due today.</p>
      : <ul className="divide-y">{team.map(([id, due, late]) => <li key={id} className="flex min-h-12 items-center justify-between gap-3 px-4 py-2 text-sm">
        <span className="min-w-0 truncate font-medium">{id === me ? "You" : staff.get(id) ?? "Someone"}</span>
        <span className="flex shrink-0 items-center gap-2 tabular-nums">
          <span className="text-slate-600">{due} due</span>
          <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", late ? "bg-rose-50 text-rose-700" : "bg-emerald-50 text-emerald-700")}>{late ? `${late} late` : "On time"}</span>
        </span>
      </li>)}</ul>}
  </section>;
}

/* ---------------------------------------------------------------- the last 7 days (loads when scrolled into view) */

function LastWeek({ ready, userId, viewKey }: { ready: boolean; userId: number; viewKey: string }) {
  const box = useRef<HTMLElement>(null);
  const [week, setWeek] = useState<Week | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");
  // Watched only once the top has loaded: before that the page is short, and this would load on a phone unseen.
  useEffect(() => {
    const element = box.current;
    if (!element || !ready) return;
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(e => e.isIntersecting)) return;
      observer.disconnect(); setState("loading");
      // The person and view in the address: the browser's 5-minute copy is never another person's.
      fetch(`/api/dashboard?part=week&for=${userId}&v=${encodeURIComponent(viewKey)}`).then(r => r.ok ? r.json() : Promise.reject(new Error()))
        .then((w: Week) => { setWeek(w); setState("idle"); }).catch(() => setState("error"));
    }, { rootMargin: "120px" });
    observer.observe(element);
    return () => observer.disconnect();
  }, [ready, userId, viewKey]);

  const steps = week ? [["New enquiries", week.steps[0]], ["Contacted", week.steps[1]], ["Qualified", week.steps[2]], ["Won", week.steps[3]]] as const : null;
  const top = Math.max(1, week?.steps[0] ?? 1);
  return <section ref={box} aria-label="Last 7 days" className="space-y-3 pt-2">
    <h2 className="text-xs font-semibold tracking-wide text-slate-500 uppercase">Last 7 days</h2>
    <div className={cn("grid gap-4", week?.meta && "lg:grid-cols-2")}>
      <Link href="/report" className="block rounded-2xl border bg-surface p-4 hover:bg-brand-softer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40">
        <div className="flex items-center justify-between"><h3 className="font-semibold">Enquiry to sale</h3><ChevronRight className="size-5 text-slate-400" aria-hidden /></div>
        {!steps && state !== "error" && <div className="mt-3 space-y-2" aria-busy="true">{[0, 1, 2, 3].map(i => <div key={i} className="h-4 animate-pulse rounded bg-slate-100" />)}</div>}
        {state === "error" && <p className="mt-2 text-sm text-rose-700">Couldn&apos;t load these figures. Open the page again to retry.</p>}
        {steps && <dl className="mt-3 space-y-2 text-sm">
          {steps.map(([label, n], i) => <div key={label} className="grid grid-cols-[6.5rem_1fr_2.5rem] items-center gap-2">
            <dt className="text-slate-600">{label}</dt>
            <dd className="h-2.5 rounded-full bg-slate-100"><div className={cn("h-full rounded-full", i === 3 ? "bg-emerald-500" : "bg-brand")} style={{ width: `${Math.round((n / top) * 100)}%` }} /></dd>
            <dd className="text-right font-medium tabular-nums">{n}</dd>
          </div>)}
          {week?.value !== null && week?.value !== undefined && <div className="flex justify-between border-t pt-2"><dt className="text-slate-600">Sales value</dt><dd className="font-semibold tabular-nums">{rupees(week.value)}</dd></div>}
        </dl>}
      </Link>
      {week?.meta && <Link href="/meta-ads" className="block rounded-2xl border bg-surface p-4 hover:bg-brand-softer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40">
        <div className="flex items-center justify-between"><h3 className="flex items-center gap-2 font-semibold"><Megaphone className="size-4" aria-hidden />Meta ads</h3><ChevronRight className="size-5 text-slate-400" aria-hidden /></div>
        <dl className="mt-3 space-y-1.5 text-sm">
          <Line label="Centers sending to Meta" value={`${week.meta.on} of ${week.meta.centers}`} tone={week.meta.on < week.meta.centers ? "text-amber-800" : undefined} />
          {week.meta.none > 0 && <Line label="Not set up" value={String(week.meta.none)} />}
          {week.meta.off > 0 && <Line label="Turned off" value={String(week.meta.off)} />}
          <Line label="Sales sent to Meta" value={String(week.meta.sent)} />
          <Line label="Need a look (30 days)" value={String(week.meta.attention)} tone={week.meta.attention ? "text-rose-700" : undefined} />
        </dl>
      </Link>}
    </div>
  </section>;
}

function Line({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return <div className="flex justify-between gap-3"><dt className="text-slate-600">{label}</dt><dd className={cn("font-medium tabular-nums", tone)}>{value}</dd></div>;
}

/* ---------------------------------------------------------------- words */

const ist = { timeZone: "Asia/Kolkata" } as const;
function greeting() {
  const hour = Number(new Date().toLocaleString("en-GB", { ...ist, hour: "numeric", hour12: false }));
  return hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
}
const todayText = () => new Date().toLocaleDateString("en-IN", { ...ist, weekday: "long", day: "numeric", month: "long" });
function since(iso: string) {
  const minutes = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `${hours} h` : `${Math.round(hours / 24)} days`;
}
const rupees = (n: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(n);
