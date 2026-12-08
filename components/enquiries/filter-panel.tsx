"use client";
import { CalendarRange, Plus, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { labels, sources, statuses } from "@/components/enquiries/shared";
import { dayStart } from "@/lib/enquiry-schedule";
import { cn } from "@/lib/utils";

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

/**
 * Design option A: every filter in view. Phones: search and New enquiry, then the filters two to a row; laptops: one
 * row of filters. The "Added" chips count what each would show with the other filters as they are.
 */
export function FilterPanel({ q, onQ, f, onChange, centers, manage, added, onAdd }: {
  q: string; onQ: (q: string) => void; f: Filters; onChange: (f: Filters) => void; centers: Array<{ id: string; name: string }>; manage: boolean;
  added?: Record<string, number>; onAdd: () => void;
}) {
  const set = <K extends keyof Filters>(key: K, value: Filters[K]) => onChange({ ...f, [key]: value });
  const changed = (Object.keys(defaultFilters) as Array<keyof Filters>).some(k => f[k] !== defaultFilters[k]);
  return <section aria-label="Filters" className="rounded-2xl border bg-surface p-3 sm:p-4">
    <div className="flex gap-2">
      <label className="relative min-w-0 flex-1">
        <span className="sr-only">Search</span>
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" aria-hidden />
        <input type="search" value={q} onChange={event => onQ(event.target.value)} placeholder="Search enquiry, name or phone"
          className="h-11 w-full rounded-xl border border-input bg-surface pr-3 pl-9 text-base outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 sm:text-sm" />
      </label>
      <Button onClick={onAdd} className="h-11 shrink-0 rounded-xl px-3.5 font-semibold"><Plus /><span className="max-[359px]:sr-only">New enquiry</span></Button>
    </div>

    <div className={cn("mt-2 grid grid-cols-2 gap-2", manage ? "lg:grid-cols-5" : "lg:grid-cols-3")}>
      {centers.length > 1 && <select aria-label="Centre" value={f.center} onChange={event => set("center", event.target.value)} className={select}>
        <option value="">All assigned centres</option>{centers.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>}
      <select aria-label="Status" value={f.state} onChange={event => set("state", event.target.value)} className={select}>{statusOptions.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      <select aria-label="Label" value={f.label} onChange={event => set("label", event.target.value)} className={select}>
        <option value="">All labels</option><option value="new">New</option>{Object.entries(labels).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      <select aria-label="Enquiry source" value={f.source} onChange={event => set("source", event.target.value)} className={select}>
        <option value="">All enquiry sources</option>{Object.entries(sources).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      {manage && <label className={cn("flex h-11 min-w-0 items-center gap-2.5 rounded-xl border border-input px-3 text-sm font-medium", centers.length > 1 && "col-span-2 lg:col-span-1")}>
        <input type="checkbox" checked={f.mine} onChange={event => set("mine", event.target.checked)} className="size-5 shrink-0 accent-[var(--color-brand)]" /><span className="truncate">Assigned to me</span></label>}
    </div>
    <select aria-label="Sort" value={f.sort} onChange={event => set("sort", event.target.value)} className={cn(select, "mt-2")}>{sortOptions.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>

    <div className="-mx-3 mt-3 flex items-center gap-2 overflow-x-auto px-3 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
      <span className="shrink-0 text-sm font-medium text-slate-500">Added</span>
      {addedOptions.map(([key, text, count]) => <button key={key} type="button" aria-pressed={f.added === key} onClick={() => set("added", key)}
        className={cn("flex h-10 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium", f.added === key ? "border-brand bg-brand text-white" : "bg-surface text-slate-700 hover:bg-brand-softer")}>
        {key === "pick" && <CalendarRange className="size-4" aria-hidden />}{text}
        {count && added?.[count] !== undefined && <span className={cn("rounded-full px-1.5 text-xs", f.added === key ? "bg-white/20" : "bg-brand-soft text-brand-text")}>{added[count]}</span>}
      </button>)}
      {changed && <button type="button" onClick={() => onChange(defaultFilters)} className="flex h-10 shrink-0 items-center gap-1 rounded-full px-3 text-sm font-medium text-brand-text hover:bg-brand-softer"><X className="size-4" aria-hidden />Clear filters</button>}
    </div>
    {f.added === "pick" && <div className="mt-2 grid grid-cols-2 gap-2 sm:max-w-md">
      <label className="grid gap-1 text-xs font-medium text-slate-600">From<input type="date" value={f.from} max={f.to || undefined} onChange={event => set("from", event.target.value)} className={select} /></label>
      <label className="grid gap-1 text-xs font-medium text-slate-600">To<input type="date" value={f.to} min={f.from || undefined} onChange={event => set("to", event.target.value)} className={select} /></label>
    </div>}
  </section>;
}
