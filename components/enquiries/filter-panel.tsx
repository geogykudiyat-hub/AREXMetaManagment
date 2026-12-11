"use client";
import { CalendarRange, Plus, Search } from "lucide-react";
import { ActiveChips, ChoiceChips, FilterGroup, FiltersButton, type ActiveFilter } from "@/components/filters";
import { Button } from "@/components/ui/button";
import { labels, sources, statuses } from "@/components/enquiries/shared";
import { dayStart } from "@/lib/enquiry-schedule";
import { cn } from "@/lib/utils";
import { DateField } from "@/components/ui/date-field";

/** What the call queue is narrowed to. Remembered on this device per person, except the search. */
export type Filters = { center: string; state: string; label: string; source: string; mine: boolean; sort: string; added: Added; from: string; to: string };
export type Added = "any" | "today" | "yesterday" | "week" | "month" | "pick";
export const defaultFilters: Filters = { center: "", state: "OPEN", label: "", source: "", mine: true, sort: "", added: "any", from: "", to: "" };

const storeKey = (userId: number) => `arex-enquiry-filters:${userId}`;
export function savedFilters(userId: number): Filters {
  if (typeof window === "undefined") return defaultFilters;
  try { return { ...defaultFilters, ...JSON.parse(localStorage.getItem(storeKey(userId)) ?? "{}") as Partial<Filters> }; } catch { return defaultFilters; }
}
export function saveFilters(userId: number, filters: Filters) { try { localStorage.setItem(storeKey(userId), JSON.stringify(filters)); } catch { /* private mode */ } }

const DAY = 86_400_000;
const istDate = (ms: number) => new Date(ms + 5.5 * 3600_000).toISOString().slice(0, 10);
const startOf = (date: string) => Date.parse(`${date}T00:00:00+05:30`);
/** The "Added" choice as the list's from/to (India days). */
export function addedRange(f: Filters, now = Date.now()): { from?: string; to?: string } {
  const today = dayStart(now);
  const iso = (ms: number) => new Date(ms).toISOString();
  switch (f.added) {
    case "today": return { from: iso(today) };
    case "yesterday": return { from: iso(today - DAY), to: iso(today) };
    case "week": return { from: iso(today - 6 * DAY) };
    case "month": return { from: iso(startOf(`${istDate(now).slice(0, 7)}-01`)) };
    case "pick": return { from: f.from ? iso(startOf(f.from)) : undefined, to: f.to ? iso(startOf(f.to) + DAY) : undefined };
    default: return {};
  }
}

const statusOptions: Array<[string, string]> = [["OPEN", "Open"], ["ANY", "All statuses"], ["WON", statuses.WON], ["LOST", statuses.LOST], ["NOREPLY", statuses.NOREPLY], ["UNQUALIFIED", statuses.UNQUALIFIED], ["FALSE", statuses.FALSE], ["dnc", "Do not contact"]];
const sortOptions: Array<[string, string]> = [["", "Contact next first"], ["no", "Newest enquiry number first"], ["new", "Newest added first"], ["old", "Oldest added first"]];
const addedOptions: Array<[Added, string, string?]> = [["any", "Any time"], ["today", "Today", "today"], ["yesterday", "Yesterday", "yesterday"], ["week", "Last 7 days", "week"], ["month", "This month", "month"], ["pick", "Pick dates"]];
const select = "h-11 w-full min-w-0 truncate rounded-xl border border-input bg-surface px-3 text-base outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 sm:text-sm";

const istDay = (date: string) => new Date(`${date}T00:00:00+05:30`).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" });

/**
 * Search and New enquiry stay in view; every other filter sits behind the Filters button (components/filters.tsx,
 * design option A, 8 Dec 2026), with a chip under the search for each one that's on. The "Added" chips count what
 * each would show with the other filters as they are.
 */
export function FilterPanel({ q, onQ, f, onChange, centers, manage, added, onAdd }: {
  q: string; onQ: (q: string) => void; f: Filters; onChange: (f: Filters) => void; centers: Array<{ id: string; name: string }>; manage: boolean;
  added?: Record<string, number>; onAdd: () => void;
}) {
  const set = <K extends keyof Filters>(key: K, value: Filters[K]) => onChange({ ...f, [key]: value });
  const reset = <K extends keyof Filters>(...keys: K[]) => () => onChange({ ...f, ...Object.fromEntries(keys.map(k => [k, defaultFilters[k]])) });
  const name = (list: Array<[string, string]>, key: string) => list.find(([k]) => k === key)?.[1] ?? key;
  const addedText = f.added === "pick"
    ? (f.from && f.to ? `Added ${istDay(f.from)} – ${istDay(f.to)}` : f.from ? `Added from ${istDay(f.from)}` : f.to ? `Added until ${istDay(f.to)}` : "")
    : `Added ${name(addedOptions.map(([k, t]) => [k, t.toLowerCase()]), f.added)}`;
  const active: ActiveFilter[] = [
    f.center && centers.length > 1 ? { key: "center", label: centers.find(c => c.id === f.center)?.name ?? "One centre", onClear: reset("center") } : null,
    f.state !== defaultFilters.state ? { key: "state", label: name(statusOptions, f.state), onClear: reset("state") } : null,
    f.label ? { key: "label", label: f.label === "new" ? "New" : labels[f.label as keyof typeof labels] ?? f.label, onClear: reset("label") } : null,
    f.source ? { key: "source", label: sources[f.source as keyof typeof sources] ?? f.source, onClear: reset("source") } : null,
    manage && !f.mine ? { key: "mine", label: "Everyone's enquiries", onClear: reset("mine") } : null,
    f.sort ? { key: "sort", label: name(sortOptions, f.sort), onClear: reset("sort") } : null,
    f.added !== "any" && addedText ? { key: "added", label: addedText, onClear: reset("added", "from", "to") } : null,
  ].filter((x): x is ActiveFilter => Boolean(x));

  return <section aria-label="Search and filters">
    <div className="flex gap-2">
      <label className="relative min-w-0 flex-1">
        <span className="sr-only">Search</span>
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" aria-hidden />
        <input type="search" value={q} onChange={event => onQ(event.target.value)} placeholder="Search name, phone, ENQ"
          className="h-11 w-full rounded-xl border border-input bg-surface pr-3 pl-9 text-base outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 sm:text-sm" />
      </label>
      <FiltersButton active={active} onClearAll={() => onChange({ ...defaultFilters, mine: manage ? defaultFilters.mine : f.mine })}>
        {centers.length > 1 && <FilterGroup label="Centre"><select aria-label="Centre" value={f.center} onChange={event => set("center", event.target.value)} className={select}>
          <option value="">All assigned centres</option>{centers.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></FilterGroup>}
        <div className="mt-4 grid grid-cols-2 gap-2 first:mt-0">
          <label className="grid gap-1.5 text-sm font-medium text-slate-600">Status
            <select value={f.state} onChange={event => set("state", event.target.value)} className={select}>{statusOptions.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label className="grid gap-1.5 text-sm font-medium text-slate-600">Label
            <select value={f.label} onChange={event => set("label", event.target.value)} className={select}>
              <option value="">All labels</option><option value="new">New</option>{Object.entries(labels).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label className="grid gap-1.5 text-sm font-medium text-slate-600">Source
            <select value={f.source} onChange={event => set("source", event.target.value)} className={select}>
              <option value="">All sources</option>{Object.entries(sources).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label className="grid gap-1.5 text-sm font-medium text-slate-600">Sort
            <select value={f.sort} onChange={event => set("sort", event.target.value)} className={select}>{sortOptions.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        </div>
        {manage && <label className="mt-3 flex h-11 items-center gap-2.5 rounded-xl border border-input px-3 text-sm font-medium">
          <input type="checkbox" checked={f.mine} onChange={event => set("mine", event.target.checked)} className="size-5 shrink-0 accent-[var(--color-brand)]" />Assigned to me</label>}
        <FilterGroup label="Added">
          <ChoiceChips value={f.added} onChange={key => set("added", key)} options={addedOptions.map(([key, text, count]) => [key, <>
            {key === "pick" && <CalendarRange className="size-4" aria-hidden />}{text}
            {count && added?.[count] !== undefined && <span className={cn("rounded-full px-1.5 text-xs", f.added === key ? "bg-white/20" : "bg-brand-soft text-brand-text")}>{added[count]}</span>}
          </>])} />
          {f.added === "pick" && <div className="mt-2 grid grid-cols-2 gap-2">
            <label className="grid gap-1 text-xs font-medium text-slate-600">From<DateField hint="Any" value={f.from} max={f.to || undefined} onChange={event => set("from", event.target.value)} /></label>
            <label className="grid gap-1 text-xs font-medium text-slate-600">To<DateField hint="Any" value={f.to} min={f.from || undefined} onChange={event => set("to", event.target.value)} /></label>
          </div>}
        </FilterGroup>
      </FiltersButton>
      <Button onClick={onAdd} className="h-11 shrink-0 rounded-xl px-3.5 font-semibold" aria-label="New enquiry"><Plus /><span className="max-sm:sr-only">New enquiry</span></Button>
    </div>
    <ActiveChips active={active} className="mt-2" />
  </section>;
}
