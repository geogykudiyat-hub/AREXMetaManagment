"use client";
import { useEffect, useState } from "react";
import { ArrowLeft, Building2, Check, ChevronDown, ChevronRight, Layers, LayoutGrid, LogOut, MapPin } from "lucide-react";
import { BrandLogo, LogoTile } from "@/components/brand-logo";
import { Sheet } from "@/components/ui/sheet";
import { orgChanged, logoUrl } from "@/components/org/shared";
import { sessionChanged, signOut, type AdminView } from "@/components/use-session";
import { useTheme } from "@/components/theme";
import type { CenterCard } from "@/lib/dashboard";
import { cn } from "@/lib/utils";

/*
 * Admin home (design option C): what an administrator sees after each sign-in, and from the grid icon beside the bell.
 * One card per center with its numbers, grouped by institution, the centers that need attention first. Opening a card
 * shows the app for that center only; inside, the switcher (CenterSwitcher) moves only between centers of the same
 * institution. The server keeps the choice on the session and does the narrowing (lib/org.ts viewOf), so nothing
 * outside it is sent to the browser. Admin home is always in the AREX navy.
 */

type Choice = { id: string; name: string; centers: Array<{ id: string; name: string; city: string; active: boolean; logoHash: string | null }> };

/** Loaded once per page load: institutions change rarely, and the Institutions Setup screen reloads the page's data. */
let choicesRequest: Promise<Choice[]> | null = null;
export const loadChoices = () => (choicesRequest ??= fetch("/api/session/view", { cache: "no-store" })
  .then(async r => { if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? "Couldn't load the institutions."); return r.json(); })
  .then((r: { institutions: Choice[] }) => r.institutions)
  .catch(e => { choicesRequest = null; throw e; }));
// Adding, renaming or deleting an institution or center (orgChanged) means the list is asked for again next time.
// Signing in or out may mean someone else, so their list is fetched afresh too.
if (typeof window !== "undefined") for (const name of ["org-changed", "app-session"]) window.addEventListener(name, () => { choicesRequest = null; });

/** `within`: the switcher inside the app, which the server only lets move inside the open institution. */
async function choose(institutionId: string | null, centerId: string | null = null, within = false) {
  const response = await fetch("/api/session/view", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ institutionId, centerId, within }) });
  if (response.status === 401) { sessionChanged(); return; }
  if (!response.ok) throw new Error(((await response.json().catch(() => ({}))) as { error?: string }).error ?? "Couldn't open it. Try again.");
  // The org data is cut to the choice on the server, so it is fetched again; the session check then re-opens the app.
  orgChanged();
  sessionChanged();
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function ViewChooser({ current, onBack }: { current?: AdminView; onBack?: () => void }) {
  useTheme("navy");
  const [list, setList] = useState<Choice[] | null>(null);
  const [cards, setCards] = useState<Record<string, CenterCard> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    loadChoices().then(l => { if (live) setList(l); }).catch(e => live && setError(e.message));
    // The numbers come second (one small request each time Admin home opens); the cards work without them.
    fetch("/api/dashboard?part=centers", { cache: "no-store" }).then(r => r.ok ? r.json() : null)
      .then((r: { cards: Record<string, CenterCard> } | null) => { if (live && r) setCards(r.cards); }).catch(() => undefined);
    return () => { live = false; };
  }, []);

  const isCurrent = (institutionId: string | null, centerId: string | null = null) =>
    Boolean(current?.chosen) && current!.institutionId === institutionId && (current!.centerId ?? null) === centerId;
  const pick = (key: string, institutionId: string | null, centerId: string | null = null) => {
    if (busy) return;
    // The one already open: nothing to save.
    if (onBack && isCurrent(institutionId, centerId)) { onBack(); return; }
    setBusy(key); setError(null);
    choose(institutionId, centerId).catch(e => { setError(e.message); setBusy(null); });
  };
  // Centers that need attention first: most overdue, then most to call; closed centers last.
  const ordered = (centers: Choice["centers"]) => [...centers].sort((a, b) =>
    Number(b.active) - Number(a.active) || (cards?.[b.id]?.[1] ?? 0) - (cards?.[a.id]?.[1] ?? 0) || (cards?.[b.id]?.[0] ?? 0) - (cards?.[a.id]?.[0] ?? 0) || a.name.localeCompare(b.name));

  return <main className="min-h-dvh bg-background pb-[env(safe-area-inset-bottom)]">
    <header className="sticky top-0 z-10 border-b bg-surface">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4 pt-[env(safe-area-inset-top)] sm:px-6">
        <div className="flex min-w-0 items-center gap-2">
          {onBack && <button type="button" onClick={onBack} aria-label="Back to the center" className="-ml-2 flex size-11 items-center justify-center rounded-full text-slate-600 hover:bg-slate-100"><ArrowLeft className="size-5" aria-hidden /></button>}
          <BrandLogo size={28} />
          <span className="truncate font-brand text-lg font-bold text-brand-text">Admin home</span>
        </div>
        <button type="button" onClick={() => void signOut()} className="flex h-11 items-center gap-2 rounded-full px-3 text-sm text-slate-600 hover:bg-slate-100"><LogOut className="size-4" aria-hidden /><span className="hidden sm:inline">Sign out</span></button>
      </div>
    </header>

    <div className="mx-auto max-w-6xl px-4 py-5 sm:px-6 sm:py-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-bold sm:text-2xl">Which center?</h1>
          <p className="mt-1 text-sm text-slate-600">Every screen then shows only that center. Centers that need attention come first.</p>
        </div>
        <button type="button" onClick={() => pick("all", null)} disabled={Boolean(busy)}
          className={cn("flex h-11 w-full items-center justify-center gap-2 rounded-full border border-brand-line bg-surface px-4 text-sm font-semibold text-brand-text hover:bg-brand-softer disabled:opacity-60 sm:w-auto", isCurrent(null) && "bg-brand-soft")}>
          <Layers className="size-4" aria-hidden />{busy === "all" ? "Opening…" : "Everything (all institutions)"}
        </button>
      </div>
      {error && <p role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p>}

      {!list && !error && <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-busy="true">
        {[0, 1, 2].map(i => <div key={i} className="h-28 animate-pulse rounded-2xl border bg-surface" />)}
      </div>}

      {list && !list.length && <div className="mt-6 rounded-2xl border border-dashed bg-surface px-5 py-10 text-center">
        <Building2 className="mx-auto size-8 text-slate-400" aria-hidden />
        <p className="mt-2 font-semibold">No institutions yet</p>
        <p className="mt-1 text-sm text-slate-600">Open everything, then create one in Institutions Setup.</p>
      </div>}

      {list?.map(i => <section key={i.id} aria-labelledby={`home-${i.id}`} className="mt-7">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <h2 id={`home-${i.id}`} className="text-sm font-semibold tracking-wide text-slate-600 uppercase">{i.name}</h2>
          {i.centers.length > 1 && <button type="button" onClick={() => pick(i.id, i.id)} disabled={Boolean(busy)}
            className={cn("-mr-2 flex h-11 items-center gap-1 rounded-full px-3 text-sm font-medium text-brand-text hover:bg-brand-softer disabled:opacity-60", isCurrent(i.id) && "bg-brand-soft")}>
            {busy === i.id ? "Opening…" : `All ${plural(i.centers.length, "center")}`}<ChevronRight className="size-4" aria-hidden /></button>}
        </div>
        {!i.centers.length ? <button type="button" onClick={() => pick(i.id, i.id)} disabled={Boolean(busy)}
          className="mt-2 w-full rounded-2xl border border-dashed bg-surface p-4 text-left text-sm text-slate-600 hover:bg-brand-softer">No centers yet. Open {i.name} to add one in Institutions Setup.</button>
        : <ul className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {ordered(i.centers).map(c => {
            const key = `${i.id}:${c.id}`;
            const n = cards?.[c.id];
            return <li key={c.id} className="min-w-0"><button type="button" onClick={() => pick(key, i.id, c.id)} disabled={Boolean(busy)}
              className={cn("flex w-full flex-col gap-3 rounded-2xl border bg-surface p-4 text-left hover:border-brand-line hover:bg-brand-softer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40 disabled:opacity-60",
                n?.[1] ? "border-rose-200" : "", isCurrent(i.id, c.id) && "border-brand ring-1 ring-brand")}>
              <span className="flex w-full items-center gap-3">
                <LogoTile src={c.logoHash ? logoUrl(c.logoHash, c.id) : null} size={40} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{c.name}</span>
                  <span className="flex items-center gap-1 text-xs text-slate-500">{c.city && <><MapPin className="size-3" aria-hidden />{c.city}</>}{!c.active && <span className="rounded-full bg-slate-100 px-1.5 text-slate-600">Closed</span>}</span>
                </span>
                {busy === key ? <span className="text-xs text-slate-500">Opening…</span>
                  : isCurrent(i.id, c.id) ? <span className="flex items-center gap-1 text-xs font-medium text-brand-text"><Check className="size-4" aria-hidden />Open now</span>
                  : n?.[1] ? <span className="shrink-0 rounded-full bg-rose-50 px-2 py-0.5 text-xs font-semibold text-rose-700">{n[1]} overdue</span>
                  : n && c.active ? <span className="shrink-0 text-xs font-medium text-emerald-700">On track</span> : null}
              </span>
              <span className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-500" aria-live="polite">
                {n ? <>
                  <span><b className="text-lg text-foreground">{n[0]}</b> to call today</span>
                  <span><b className="text-lg text-foreground">{n[2]}</b> sold, 7 days</span>
                  <span><b className="text-lg text-foreground">{n[3]}</b> staff</span>
                </> : <span className="h-7 w-40 animate-pulse rounded bg-slate-100" aria-hidden />}
              </span>
            </button></li>;
          })}
        </ul>}
      </section>)}
    </div>
  </main>;
}

/**
 * Inside the app, for administrators: the pill under the logo ("Calicut ▾"). It lists only the centers of the institution
 * that is open, and "Admin home" for anything else.
 */
export function CenterSwitcher({ view, label, onAdminHome, className }: { view: AdminView; label: string; onAdminHome: () => void; className?: string }) {
  const [open, setOpen] = useState(false);
  const [inst, setInst] = useState<Choice | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => {
    if (!open || !view.institutionId) return;
    let live = true;
    loadChoices().then(l => { if (live) setInst(l.find(i => i.id === view.institutionId) ?? null); }).catch(e => live && setError(e.message));
    return () => { live = false; };
  }, [open, view.institutionId]);

  const pick = (centerId: string | null) => {
    if (busy) return;
    if ((view.centerId ?? null) === centerId) { setOpen(false); return; }
    setBusy(centerId ?? "all"); setError(null);
    choose(view.institutionId, centerId, true).catch(e => { setError(e.message); setBusy(null); });
  };
  const row = "flex min-h-12 w-full items-center gap-3 rounded-xl border px-3 py-2 text-left text-sm hover:bg-brand-softer disabled:opacity-60";

  return <>
    {/* "All institutions" has no centers to switch between: the pill goes straight to Admin home. */}
    <button type="button" onClick={() => view.institutionId ? setOpen(true) : onAdminHome()} aria-haspopup="dialog"
      className={cn("flex h-9 max-w-full min-w-0 items-center gap-1 rounded-full border border-brand-line bg-brand-softer px-3 text-sm font-semibold text-brand-text hover:bg-brand-soft", className)}>
      <span className="truncate">{label}</span><ChevronDown className="size-4 shrink-0" aria-hidden />
    </button>
    {open && <Sheet title={inst?.name ?? "Centers"} onClose={() => setOpen(false)}>
      {error && <p role="alert" className="mb-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
      {!inst && !error ? <div className="space-y-2" aria-busy="true">{[0, 1].map(i => <div key={i} className="h-12 animate-pulse rounded-xl bg-slate-100" />)}</div>
      : inst && <ul className="space-y-2">
        {inst.centers.map(c => {
          const on = view.centerId === c.id;
          return <li key={c.id}><button type="button" onClick={() => pick(c.id)} disabled={Boolean(busy)} className={cn(row, on && "border-brand-line bg-brand-soft")}>
            <LogoTile src={c.logoHash ? logoUrl(c.logoHash, c.id) : null} size={32} />
            <span className="min-w-0 flex-1"><span className="block truncate font-medium">{c.name}</span>{c.city && <span className="block truncate text-xs text-slate-500">{c.city}{!c.active && " · Closed"}</span>}</span>
            {busy === c.id ? <span className="text-xs text-slate-500">Opening…</span> : on ? <span className="text-xs font-medium text-brand-text">Open now</span> : <ChevronRight className="size-4 text-slate-400" aria-hidden />}
          </button></li>;
        })}
        {inst.centers.length > 1 && <li><button type="button" onClick={() => pick(null)} disabled={Boolean(busy)} className={cn(row, "border-dashed", !view.centerId && "border-solid border-brand-line bg-brand-soft")}>
          <span className="flex-1 font-medium">All {inst.name} centers</span>{busy === "all" && <span className="text-xs text-slate-500">Opening…</span>}</button></li>}
      </ul>}
      <button type="button" onClick={() => { setOpen(false); onAdminHome(); }} className="mt-4 flex h-11 w-full items-center justify-center gap-2 rounded-full text-sm font-medium text-slate-600 hover:bg-slate-100">
        <LayoutGrid className="size-4" aria-hidden />Another institution: Admin home</button>
    </Sheet>}
  </>;
}
