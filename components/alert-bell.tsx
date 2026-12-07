"use client";
import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Bell, BellOff, X } from "lucide-react";
import { requestEnquiry, usePulse, type Alert } from "@/components/app-shell";
import { enquiryNo } from "@/components/enquiries/shared";
import { cn } from "@/lib/utils";

/** What each kind of alert says, and its colour. Team alerts are about someone else's enquiry. */
export const alertKinds: Record<string, { label: string; dot: string; team?: boolean }> = {
  new: { label: "New enquiry, not replied yet", dot: "bg-rose-500" },
  loss: { label: "Ask why they didn't buy", dot: "bg-amber-500" },
  stock: { label: "Back in stock", dot: "bg-emerald-500" },
  assigned: { label: "Handed to you", dot: "bg-brand" },
  uncalled: { label: "Not called after 30 minutes", dot: "bg-rose-500", team: true },
  ready: { label: "Ready to buy, a day overdue", dot: "bg-amber-500", team: true },
  review: { label: "Marked for review", dot: "bg-slate-400", team: true },
};

/** Design option A: a bell on every screen; its alerts drop down (a sheet from the bottom on phones), each can be cleared. */
export function AlertBell() {
  const { alerts, clear, staff } = usePulse();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const path = usePathname();

  // Other screens (the dashboard's "Needs you") can open the list.
  useEffect(() => {
    const onAsk = () => setOpen(true);
    window.addEventListener("open-alerts", onAsk);
    return () => window.removeEventListener("open-alerts", onAsk);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    const onDown = (event: MouseEvent) => { if (box.current && !box.current.contains(event.target as Node)) setOpen(false); };
    document.addEventListener("keydown", onKey); document.addEventListener("mousedown", onDown);
    return () => { document.removeEventListener("keydown", onKey); document.removeEventListener("mousedown", onDown); };
  }, [open]);

  const go = (alert: Alert) => {
    setOpen(false);
    // On the call queue already, it opens the enquiry itself; from anywhere else, go there first.
    if (path === "/calls") window.dispatchEvent(new CustomEvent("open-enquiry", { detail: alert[3] }));
    else { requestEnquiry(alert[3]); router.push("/calls"); }
  };
  const count = alerts.length;

  return <div ref={box} className="relative">
    <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open} aria-haspopup="dialog"
      aria-label={count ? `Alerts, ${count} new` : "Alerts"} title="Alerts"
      className="relative flex size-11 items-center justify-center rounded-full text-slate-600 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40">
      <Bell className="size-5" aria-hidden />
      {count > 0 && <span className="absolute top-1.5 right-1.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-rose-600 px-1 text-[11px] font-semibold text-white" aria-hidden>{count > 9 ? "9+" : count}</span>}
    </button>

    {open && <>
      {/* Phone: a dimmed page behind a sheet from the bottom. */}
      <div className="fixed inset-0 z-40 bg-slate-950/40 sm:hidden" aria-hidden onClick={() => setOpen(false)} />
      <div role="dialog" aria-label="Alerts" className={cn(
        "fixed inset-x-0 bottom-0 z-50 max-h-[80dvh] overflow-y-auto rounded-t-3xl bg-surface pb-[env(safe-area-inset-bottom)] shadow-xl",
        "sm:absolute sm:inset-x-auto sm:right-0 sm:bottom-auto sm:top-12 sm:w-96 sm:max-h-[70vh] sm:rounded-2xl sm:border")}>
        <div className="sticky top-0 flex items-center justify-between gap-3 border-b bg-surface px-4 py-3">
          <h2 className="font-semibold">Alerts</h2>
          <div className="flex items-center gap-1">
            {count > 1 && <button type="button" onClick={() => clear(alerts)} className="h-9 rounded-lg px-3 text-sm font-medium text-brand-text hover:bg-brand-softer">Clear all</button>}
            <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="flex size-9 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 sm:hidden"><X className="size-5" aria-hidden /></button>
          </div>
        </div>
        {count === 0
          ? <div className="flex flex-col items-center px-6 py-10 text-center text-slate-500"><BellOff className="size-7" aria-hidden /><p className="mt-2 text-sm">You&apos;re all caught up.</p></div>
          : <ul className="divide-y">
            {alerts.map(alert => {
              const [kind, no, owner, id] = alert;
              const k = alertKinds[kind] ?? { label: kind, dot: "bg-slate-400" };
              return <li key={`${kind}|${id}`} className="flex items-center gap-1 pr-2">
                <button type="button" onClick={() => go(alert)} className="flex min-h-16 min-w-0 flex-1 items-start gap-3 px-4 py-3 text-left hover:bg-brand-softer focus-visible:bg-brand-softer focus-visible:outline-none">
                  <span className={cn("mt-1.5 size-2.5 shrink-0 rounded-full", k.dot)} aria-hidden />
                  <span className="min-w-0">
                    <span className="block text-sm font-medium">{k.label}</span>
                    <span className="block truncate text-sm text-slate-500">{enquiryNo(no)}{k.team && staff.get(owner) ? ` · ${staff.get(owner)?.split(" ")[0]}` : ""}</span>
                  </span>
                </button>
                <button type="button" onClick={() => clear([alert])} aria-label={`Clear: ${k.label}, ${enquiryNo(no)}`} title="Clear"
                  className="flex size-11 shrink-0 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-700"><X className="size-4" aria-hidden /></button>
              </li>;
            })}
          </ul>}
      </div>
    </>}
  </div>;
}
