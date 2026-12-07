"use client";
import { useEffect, useState } from "react";
import { ArrowLeft, Building2, Check, ChevronDown, ChevronRight, Layers, LogOut, MapPin } from "lucide-react";
import { BrandLogo, LogoTile } from "@/components/brand-logo";
import { orgChanged, logoUrl } from "@/components/org/shared";
import { sessionChanged, signOut, type AdminView } from "@/components/use-session";
import { cn } from "@/lib/utils";

/*
 * Design option C: after each sign-in an administrator lands on "Where to?", every institution with its centers
 * underneath. Choosing an institution (or one of its centers, or all institutions) opens the app showing only that;
 * the breadcrumb at the top of the menu opens this page again. The server keeps the choice on the session and does the
 * narrowing (lib/org.ts viewOf), so nothing outside it is sent to the browser.
 */

type Choice = { id: string; name: string; shortName: string; centers: Array<{ id: string; name: string; city: string; active: boolean; logoHash: string | null }> };

/** Loaded once per page load: institutions change rarely, and the Institutions Setup screen reloads the page's data. */
let choicesRequest: Promise<Choice[]> | null = null;
const loadChoices = () => (choicesRequest ??= fetch("/api/session/view", { cache: "no-store" })
  .then(async r => { if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? "Couldn't load the institutions."); return r.json(); })
  .then((r: { institutions: Choice[] }) => r.institutions)
  .catch(e => { choicesRequest = null; throw e; }));
// Adding, renaming or deleting an institution or center (orgChanged) means the list is asked for again next time.
// Signing in or out may mean someone else, so their list is fetched afresh too.
if (typeof window !== "undefined") for (const name of ["org-changed", "app-session"]) window.addEventListener(name, () => { choicesRequest = null; });

async function choose(institutionId: string | null, centerId: string | null = null) {
  const response = await fetch("/api/session/view", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ institutionId, centerId }) });
  if (response.status === 401) { sessionChanged(); return; }
  if (!response.ok) throw new Error(((await response.json().catch(() => ({}))) as { error?: string }).error ?? "Couldn't open it. Try again.");
  // The org data is cut to the choice on the server, so it is fetched again; the session check then re-opens the app.
  orgChanged();
  sessionChanged();
}

export function ViewChooser({ current, onBack }: { current?: AdminView; onBack?: () => void }) {
  const [list, setList] = useState<Choice[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  // Phones show one institution's centers at a time; the chosen one (or the only one) starts open.
  const [open, setOpen] = useState<string | null>(current?.institutionId ?? null);
  useEffect(() => {
    let live = true;
    loadChoices().then(l => { if (!live) return; setList(l); if (l.length === 1) setOpen(l[0].id); }).catch(e => live && setError(e.message));
    return () => { live = false; };
  }, []);

  const pick = (key: string, institutionId: string | null, centerId: string | null = null) => {
    if (busy) return;
    // The one already open: nothing to save.
    if (onBack && isCurrent(institutionId, centerId)) { onBack(); return; }
    setBusy(key); setError(null);
    choose(institutionId, centerId).catch(e => { setError(e.message); setBusy(null); });
  };
  const isCurrent = (institutionId: string | null, centerId: string | null = null) =>
    Boolean(current?.chosen) && current!.institutionId === institutionId && (current!.centerId ?? null) === centerId;

  return <main className="min-h-dvh bg-background pb-[env(safe-area-inset-bottom)]">
    <header className="sticky top-0 z-10 border-b bg-surface">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4 pt-[env(safe-area-inset-top)] sm:px-6">
        <div className="flex min-w-0 items-center gap-2">
          {onBack && <button type="button" onClick={onBack} aria-label="Back" className="-ml-2 flex size-11 items-center justify-center rounded-full text-slate-600 hover:bg-slate-100"><ArrowLeft className="size-5" aria-hidden /></button>}
          <BrandLogo size={26} />
          <span className="truncate font-brand text-lg font-bold text-brand-text">Where to?</span>
        </div>
        <button type="button" onClick={() => void signOut()} className="flex h-11 items-center gap-2 rounded-full px-3 text-sm text-slate-600 hover:bg-slate-100"><LogOut className="size-4" aria-hidden /><span className="hidden sm:inline">Sign out</span></button>
      </div>
    </header>

    <div className="mx-auto max-w-6xl px-4 py-5 sm:px-6 sm:py-8">
      <h1 className="text-xl font-bold sm:text-2xl">Choose an institution</h1>
      <p className="mt-1 text-sm text-slate-600">Every screen then shows only its enquiries, customers and Meta ads. Pick a center to narrow it further.</p>
      {error && <p role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p>}

      {!list && !error && <div className="mt-6 grid gap-3 md:grid-cols-2 lg:grid-cols-3" aria-busy="true">
        {[0, 1, 2].map(i => <div key={i} className="h-36 animate-pulse rounded-2xl border bg-surface" />)}
      </div>}

      {list && <>
        {!list.length && <div className="mt-6 rounded-2xl border border-dashed bg-surface px-5 py-10 text-center">
          <Building2 className="mx-auto size-8 text-slate-400" aria-hidden />
          <p className="mt-2 font-semibold">No institutions yet</p>
          <p className="mt-1 text-sm text-slate-600">Open all institutions, then create one in Institutions Setup.</p>
        </div>}

        <ul className="mt-6 grid items-start gap-3 md:grid-cols-2 lg:grid-cols-3">
          {list.map(i => {
            const expanded = open === i.id;
            const centers = i.centers;
            return <li key={i.id} className={cn("rounded-2xl border bg-surface", current?.chosen && current.institutionId === i.id ? "border-brand ring-1 ring-brand" : "")}>
              <div className="flex items-stretch">
                <button type="button" onClick={() => pick(i.id, i.id)} disabled={Boolean(busy)}
                  className="flex min-h-16 min-w-0 flex-1 items-center gap-3 rounded-l-2xl px-4 py-3 text-left hover:bg-brand-softer focus-visible:bg-brand-softer focus-visible:outline-none disabled:opacity-60">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand-text"><Building2 className="size-5" aria-hidden /></span>
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">{i.name}</span>
                    <span className="block text-sm text-slate-600">{busy === i.id ? "Opening…" : centers.length === 1 ? "1 center" : `${centers.length} centers`}{isCurrent(i.id) && " · open now"}</span>
                  </span>
                </button>
                {/* Phones and tablets fold the centers away; laptops always show them. */}
                {centers.length > 0 && <button type="button" onClick={() => setOpen(expanded ? null : i.id)} aria-expanded={expanded} aria-label={expanded ? `Hide ${i.name}'s centers` : `Show ${i.name}'s centers`}
                  className="flex w-12 shrink-0 items-center justify-center rounded-r-2xl border-l text-slate-500 hover:bg-brand-softer lg:hidden">
                  <ChevronDown className={cn("size-5 transition-transform", expanded && "rotate-180")} aria-hidden /></button>}
              </div>
              {centers.length > 0 && <ul className={cn("border-t px-2 py-2", expanded ? "block" : "hidden lg:block")}>
                {centers.map(c => {
                  const key = `${i.id}:${c.id}`;
                  return <li key={c.id}><button type="button" onClick={() => pick(key, i.id, c.id)} disabled={Boolean(busy)}
                    className={cn("flex min-h-12 w-full items-center gap-3 rounded-xl px-2 py-1.5 text-left text-sm hover:bg-brand-softer focus-visible:bg-brand-softer focus-visible:outline-none disabled:opacity-60", isCurrent(i.id, c.id) && "bg-brand-soft")}>
                    <LogoTile src={c.logoHash ? logoUrl(c.logoHash, c.id) : null} size={32} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{c.name}</span>
                      <span className="flex items-center gap-1 text-xs text-slate-500">{c.city && <><MapPin className="size-3" aria-hidden />{c.city}</>}{!c.active && <span className="rounded-full bg-slate-100 px-1.5 text-slate-600">Closed</span>}</span>
                    </span>
                    {busy === key ? <span className="text-xs text-slate-500">Opening…</span> : isCurrent(i.id, c.id) ? <Check className="size-4 text-brand-text" aria-label="Open now" /> : <ChevronRight className="size-4 text-slate-400" aria-hidden />}
                  </button></li>;
                })}
              </ul>}
            </li>;
          })}
        </ul>

        <button type="button" onClick={() => pick("all", null)} disabled={Boolean(busy)}
          className={cn("mt-3 flex min-h-14 w-full items-center gap-3 rounded-2xl border border-dashed bg-surface px-4 py-3 text-left hover:bg-brand-softer disabled:opacity-60 md:w-auto md:pr-6", isCurrent(null) && "border-solid border-brand")}>
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600"><Layers className="size-5" aria-hidden /></span>
          <span><span className="block font-semibold">All institutions</span><span className="block text-sm text-slate-600">{busy === "all" ? "Opening…" : "Everything, mixed together"}</span></span>
        </button>
      </>}
    </div>
  </main>;
}

/**
 * The breadcrumb at the top of the menu: "DSA Global › All centers". Opens the choose page. `stacked` (the laptop
 * sidebar, which is narrow) puts the two parts on two lines so neither is cut short.
 */
export function ViewCrumb({ institution, center, onClick, stacked, className }: { institution: string; center: string; onClick: () => void; stacked?: boolean; className?: string }) {
  if (stacked) return <button type="button" onClick={onClick} title="Change institution or center"
    className={cn("flex min-h-12 w-full items-center gap-2 rounded-xl border bg-surface px-3 py-1.5 text-left hover:bg-brand-softer", className)}>
    <span className="min-w-0 flex-1">
      <span className="block truncate text-xs text-slate-500">{institution}</span>
      <span className="block truncate text-sm font-medium text-brand-text">{center}</span>
    </span>
    <ChevronDown className="size-4 shrink-0 text-slate-500" aria-hidden />
  </button>;
  return <button type="button" onClick={onClick} title="Change institution or center"
    className={cn("flex h-9 max-w-full min-w-0 items-center gap-1 rounded-full border bg-surface px-3 text-sm text-slate-700 hover:bg-brand-softer", className)}>
    <span className="truncate font-medium text-brand-text">{institution}</span>
    <ChevronRight className="size-3.5 shrink-0 text-slate-400" aria-hidden />
    <span className="truncate">{center}</span>
    <ChevronDown className="size-4 shrink-0 text-slate-500" aria-hidden />
  </button>;
}
