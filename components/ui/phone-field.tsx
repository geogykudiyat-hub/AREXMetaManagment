"use client";
import { useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { countries, countryOf, flag } from "@/lib/phone";
import { cn } from "@/lib/utils";

/**
 * Design option A (11 Dec 2026): a phone box with its country code on a button beside it. The button opens a
 * searchable list under the field (not a second sheet, so it sits inside any form or sheet on a phone, tablet or
 * laptop). The center's country comes first. Turn what's typed into a stored number with joinPhone (lib/phone.ts).
 */
export function PhoneField({ country, onCountry, value, onChange, pinned, className, ...input }:
  { country: string; onCountry: (iso: string) => void; value: string; onChange: (text: string) => void; pinned?: string } & Omit<React.ComponentProps<"input">, "value" | "onChange">) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const number = useRef<HTMLInputElement>(null);
  const current = countryOf(country);
  const shown = useMemo(() => {
    const term = q.trim().toLowerCase().replace(/^\+/, "");
    const found = term ? countries.filter(c => c.name.toLowerCase().includes(term) || c.dial.startsWith(term) || c.iso.toLowerCase() === term) : countries;
    // The center's own country, then the one chosen now, on top.
    const top = [...new Set([pinned, country].filter(Boolean) as string[])].map(iso => found.find(c => c.iso === iso)).filter(Boolean) as typeof countries;
    return [...top, ...found.filter(c => !top.includes(c))];
  }, [q, pinned, country]);
  const pick = (iso: string) => { onCountry(iso); setOpen(false); setQ(""); requestAnimationFrame(() => number.current?.focus()); };

  return <div className="grid gap-2">
    <div className="flex gap-2">
      <button type="button" aria-label={`Country code: ${current.name} +${current.dial}. Change`} aria-expanded={open} onClick={() => setOpen(!open)}
        className="flex h-11 shrink-0 items-center gap-1.5 rounded-md border border-input bg-surface px-2.5 text-base font-medium tabular-nums hover:bg-brand-softer focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 sm:text-sm">
        <span aria-hidden className="text-lg leading-none">{flag(current.iso)}</span>+{current.dial}<ChevronDown className={cn("size-4 text-slate-500 transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      <Input ref={number} type="tel" inputMode="tel" autoComplete="off" value={value} onChange={event => onChange(event.target.value)}
        placeholder={current.iso === "IN" ? "98765 43210" : "Number without +" + current.dial} className={cn("h-11 min-w-0 flex-1 text-base sm:text-sm", className)} {...input} />
    </div>
    {open && <div className="rounded-xl border bg-surface p-2 shadow-sm">
      <label className="relative block"><span className="sr-only">Search country or code</span>
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" aria-hidden />
        <Input autoFocus type="search" value={q} onChange={event => setQ(event.target.value)} placeholder="Country or code"
          onKeyDown={event => {
            // Escape closes this list only, not the sheet around it.
            if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); setOpen(false); setQ(""); }
            if (event.key === "Enter") { event.preventDefault(); if (shown[0]) pick(shown[0].iso); }
          }} className="h-11 pl-9 text-base sm:text-sm" /></label>
      <ul role="listbox" aria-label="Countries" className="mt-1 max-h-60 overflow-y-auto overscroll-contain">
        {shown.map(c => <li key={c.iso} role="option" aria-selected={c.iso === country}>
          <button type="button" onClick={() => pick(c.iso)} className={cn("flex min-h-11 w-full items-center gap-3 rounded-lg px-2 text-left text-sm hover:bg-brand-softer", c.iso === country && "font-semibold")}>
            <span aria-hidden className="text-lg leading-none">{flag(c.iso)}</span><span className="min-w-0 flex-1 truncate">{c.name}</span>
            <span className="text-slate-500 tabular-nums">+{c.dial}</span>{c.iso === country && <Check className="size-4 text-brand" aria-hidden />}
          </button></li>)}
        {!shown.length && <li className="px-2 py-3 text-sm text-slate-500">No country matches.</li>}
      </ul>
    </div>}
  </div>;
}

/** A center's country, as a plain list (the device's own picker on phones). */
export function CountrySelect({ value, onChange, className, ...rest }: { value: string; onChange: (iso: string) => void } & Omit<React.ComponentProps<"select">, "value" | "onChange">) {
  return <select value={value} onChange={event => onChange(event.target.value)} className={cn("h-11 rounded-md border border-input bg-surface px-3 text-base sm:text-sm", className)} {...rest}>
    {countries.map(c => <option key={c.iso} value={c.iso}>{c.name} (+{c.dial})</option>)}
  </select>;
}
