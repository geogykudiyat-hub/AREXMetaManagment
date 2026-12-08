"use client";
import { useEffect, useId, useRef, useState } from "react";
import { Check, ChevronDown, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Option A (8 Dec): the categories a center's manager set up, as a dropdown with a search box; one or more can be
 * chosen. Values are category names, as enquiries store them. The list opens in place (no floating layer), so it is
 * never cut off inside a sheet on a small phone.
 */
export function CategoryPicker({ options, value, onChange, disabledText, label = "Category" }: {
  options: string[]; value: string[]; onChange: (names: string[]) => void; disabledText?: string; label?: string;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const listId = useId();
  const shown = options.filter(o => o.toLowerCase().includes(q.trim().toLowerCase()));
  const toggle = (name: string) => onChange(value.includes(name) ? value.filter(v => v !== name) : [...value, name]);

  // Closes when focus or a tap goes elsewhere.
  useEffect(() => {
    if (!open) return;
    const away = (event: Event) => { if (!box.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", away); document.addEventListener("focusin", away);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("focusin", away); };
  }, [open]);

  const disabled = Boolean(disabledText) || !options.length;
  return <div ref={box} className="grid gap-1.5 text-sm font-medium">
    <span id={`${listId}-label`}>{label} <span className="text-xs font-normal text-slate-500">Optional · one or more</span></span>
    <button type="button" disabled={disabled} aria-haspopup="listbox" aria-expanded={open} aria-labelledby={`${listId}-label`} onClick={() => setOpen(o => !o)}
      className="flex min-h-11 w-full items-center gap-2 rounded-xl border border-input bg-surface px-3 py-1.5 text-left text-base font-normal disabled:opacity-60 sm:text-sm">
      {/* Locked (a closed enquiry, say) still shows what was chosen. */}
      <span className={cn("min-w-0 flex-1 truncate", !value.length && "text-slate-500")}>
        {value.length ? value.join(", ") : disabled ? disabledText ?? "No categories set up for this center yet" : "Choose categories"}
      </span>
      <ChevronDown className={cn("size-4 shrink-0 text-slate-500 transition-transform", open && "rotate-180")} aria-hidden />
    </button>
    {!disabled && value.length > 0 && <div className="flex flex-wrap gap-1.5">
      {value.map(v => <button key={v} type="button" onClick={() => toggle(v)} aria-label={`Remove ${v}`} className="inline-flex h-8 items-center gap-1 rounded-full bg-brand-soft px-2.5 text-sm font-normal text-brand-text hover:bg-brand-softer">{v}<X className="size-3.5" aria-hidden /></button>)}
    </div>}
    {open && <div className="rounded-xl border bg-surface p-2 shadow-sm">
      <label className="relative block">
        <span className="sr-only">Search categories</span>
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" aria-hidden />
        <input autoFocus value={q} onChange={event => setQ(event.target.value)} placeholder="Search categories"
          onKeyDown={event => { if (event.key === "Escape") { event.stopPropagation(); setOpen(false); } if (event.key === "Enter") { event.preventDefault(); if (shown.length === 1) toggle(shown[0]); } }}
          className="h-11 w-full rounded-lg border border-input bg-surface pr-3 pl-9 text-base font-normal outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 sm:text-sm" />
      </label>
      <ul role="listbox" aria-multiselectable="true" aria-labelledby={`${listId}-label`} className="mt-1 max-h-56 overflow-y-auto">
        {shown.map(o => { const on = value.includes(o); return <li key={o} role="option" aria-selected={on}>
          <button type="button" onClick={() => toggle(o)} className={cn("flex min-h-11 w-full items-center justify-between gap-2 rounded-lg px-3 text-left font-normal hover:bg-brand-softer", on && "font-semibold text-brand-text")}>
            {o}{on && <Check className="size-4 shrink-0" aria-hidden />}</button></li>; })}
        {!shown.length && <li className="px-3 py-3 text-sm font-normal text-slate-500">No category matches &quot;{q}&quot;.</li>}
      </ul>
      <button type="button" onClick={() => setOpen(false)} className="mt-1 h-10 w-full rounded-lg text-sm font-semibold text-brand-text hover:bg-brand-softer">Done</button>
    </div>}
  </div>;
}

/** Products asked for, typed freely: one per line or separated by commas. */
export const splitProducts = (text: string) => text.split(/[\n,]+/).map(p => p.trim()).filter(Boolean).slice(0, 20).map(p => p.slice(0, 120));
