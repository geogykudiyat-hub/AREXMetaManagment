"use client";
import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

/** A panel over the page: rises from the bottom on phones, a centred box from 640 px wide. Escape or the backdrop closes it. */
export function Sheet({ title, onClose, children, className }: { title: string; onClose: () => void; children: React.ReactNode; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  // The latest onClose, so a parent passing a new function each render doesn't re-run the setup below (which would
  // hand focus back to the page behind the sheet every time something inside it changed).
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") close.current(); };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = ""; previous?.focus?.(); };
  }, []);
  return <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/40 sm:items-center sm:p-6" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div ref={box} role="dialog" aria-modal="true" aria-label={title} className={cn("max-h-[92dvh] w-full overflow-y-auto rounded-t-3xl bg-surface p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-xl sm:max-w-md sm:rounded-3xl sm:p-6", className)}>
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="min-w-0 text-lg font-bold break-words">{title}</h2>
        <button type="button" onClick={onClose} aria-label="Close" className="-mr-2 flex size-11 shrink-0 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40"><X className="size-5" aria-hidden /></button>
      </div>
      {children}
    </div>
  </div>;
}
