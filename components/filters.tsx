"use client";
import { useEffect, useRef, useState } from "react";
import { SlidersHorizontal, X } from "lucide-react";
import { Sheet } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

/*
 * Filters kept out of the way until wanted (design option A, 8 Dec 2026). One "Filters" button, with the number that
 * are on, opens them: a sheet from the bottom on phones and tablets, a panel under the button on laptops. Filters
 * apply as they're picked, as before; the chips under the search show what's on and clear one with a tap.
 */

/** A filter that's on, as a chip: its label, and what clearing it does. */
export type ActiveFilter = { key: string; label: string; onClear: () => void };

// A panel under the button only where it fits: wide and tall enough (the call queue's is about 560 px). Otherwise a sheet.
const laptop = "(min-width: 1024px) and (min-height: 760px)";

/** `compact`: just the icon and count on phones, where the row is shared with other controls. */
export function FiltersButton({ active, onClearAll, children, align = "right", compact, className }: {
  active: ActiveFilter[]; onClearAll?: () => void; children: React.ReactNode; align?: "left" | "right"; compact?: boolean; className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [wide, setWide] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const query = window.matchMedia(laptop);
    const update = () => setWide(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  const panel = useRef<HTMLDivElement>(null);
  // Laptop panel: focus moves to its first control; a click outside it, or Escape, closes it (the sheet does this itself).
  useEffect(() => {
    if (!open || !wide) return;
    panel.current?.querySelector<HTMLElement>("select, input, button")?.focus();
    const onDown = (event: MouseEvent) => { if (!wrap.current?.contains(event.target as Node)) setOpen(false); };
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") { setOpen(false); button.current?.focus(); } };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open, wide]);

  const count = active.length;
  const footer = <div className="mt-5 flex gap-2">
    {onClearAll && count > 0 && <button type="button" onClick={onClearAll} className="h-11 flex-1 rounded-xl border text-sm font-medium text-slate-700 hover:bg-slate-50">Clear all</button>}
    <button type="button" onClick={() => { setOpen(false); button.current?.focus(); }} className="h-11 flex-1 rounded-xl bg-brand text-sm font-semibold text-white hover:opacity-90">Done</button>
  </div>;

  // Laptop panel: tabbing out of it closes it, so focus never wanders the page with the panel still open.
  const onBlur = (event: React.FocusEvent) => { if (wide && open && event.relatedTarget && !wrap.current?.contains(event.relatedTarget as Node)) setOpen(false); };
  return <div ref={wrap} onBlur={onBlur} className={cn("relative shrink-0", className)}>
    <button ref={button} type="button" onClick={() => setOpen(o => !o)} aria-expanded={open} aria-haspopup="dialog"
      aria-label={count ? `Filters, ${count} on` : "Filters"}
      className={cn("flex h-11 items-center gap-2 rounded-xl border bg-surface px-3.5 text-sm font-medium text-slate-700 hover:bg-brand-softer", count > 0 && "border-brand-line text-brand-text")}>
      <SlidersHorizontal className="size-4" aria-hidden /><span className={compact ? "max-sm:sr-only" : "max-[359px]:sr-only"}>Filters</span>
      {count > 0 && <span className="flex size-5 items-center justify-center rounded-full bg-brand text-xs font-semibold text-white" aria-hidden>{count}</span>}
    </button>
    {open && (wide
      ? <div ref={panel} role="dialog" aria-label="Filters" className={cn("absolute top-full z-40 mt-2 w-[26rem] max-w-[calc(100vw-2rem)] rounded-2xl border bg-surface p-4 shadow-xl", align === "right" ? "right-0" : "left-0")}>
        {children}{footer}</div>
      : <Sheet title="Filters" onClose={() => setOpen(false)}>{children}{footer}</Sheet>)}
  </div>;
}

/** What's on, under the search: one chip each, × clears it. Nothing when no filter is on. */
export function ActiveChips({ active, className }: { active: ActiveFilter[]; className?: string }) {
  if (!active.length) return null;
  return <ul aria-label="Filters on" className={cn("flex flex-wrap gap-1.5", className)}>
    {active.map(f => <li key={f.key}>
      <button type="button" onClick={f.onClear} aria-label={`Clear ${f.label}`}
        className="flex h-8 max-w-[16rem] items-center gap-1 rounded-full bg-brand-soft pr-2 pl-3 text-sm font-medium text-brand-text hover:bg-brand-softer">
        <span className="truncate">{f.label}</span><X className="size-3.5 shrink-0" aria-hidden /></button>
    </li>)}
  </ul>;
}

/** A labelled group inside the filters (a heading over its control). */
export function FilterGroup({ label, children }: { label: string; children: React.ReactNode }) {
  return <fieldset className="mt-4 first:mt-0">
    <legend className="mb-1.5 text-sm font-medium text-slate-600">{label}</legend>
    {children}
  </fieldset>;
}

/** Choices as chips that wrap (no sideways scrolling inside the panel). */
export function ChoiceChips<K extends string>({ value, options, onChange }: { value: K; options: Array<[K, React.ReactNode]>; onChange: (k: K) => void }) {
  return <div className="flex flex-wrap gap-1.5">
    {options.map(([k, text]) => <button key={k} type="button" aria-pressed={value === k} onClick={() => onChange(k)}
      className={cn("flex h-10 items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium", value === k ? "border-brand bg-brand text-white" : "bg-surface text-slate-700 hover:bg-brand-softer")}>{text}</button>)}
  </div>;
}
