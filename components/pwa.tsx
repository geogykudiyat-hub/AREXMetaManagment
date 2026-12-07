"use client";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Download, Share, SquarePlus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { pwaName } from "@/lib/site";
import { cn } from "@/lib/utils";

/*
 * The installable app (PWA). PwaSetup (in the root layout) starts the service worker (public/sw.js) and catches the
 * browser's install offer. Staff are asked once, with a banner after sign-in (InstallBanner); "Not now" hides it for
 * good on that device, and the menu's "Install app" (InstallButton) stays for later. iPhones and iPads have no install
 * offer: there the steps (Share → Add to Home Screen) are shown instead. Nothing shows once the app is installed.
 */

type InstallPrompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };
const dismissedKey = "arex-install-dismissed";

/* ---------------------------------------------------------------- one shared state for every component */

let offer: InstallPrompt | null = null;
let installed = false;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach(l => l());
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

/** Running as the installed app (its own window), not in a browser tab. */
const standalone = () => window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
/** iPhone, iPad (which says "Macintosh" but has touch) and iPod, in Safari: installed by hand from the Share menu. */
const appleMobile = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.userAgent.includes("Macintosh") && navigator.maxTouchPoints > 1);

type Install = { kind: "none" | "prompt" | "apple" };
let snapshot: Install = { kind: "none" };
function current(): Install {
  const kind = installed || standalone() ? "none" : offer ? "prompt" : appleMobile() ? "apple" : "none";
  if (kind !== snapshot.kind) snapshot = { kind };
  return snapshot;
}
const serverSnapshot: Install = { kind: "none" };
export const useInstall = () => useSyncExternalStore(subscribe, current, () => serverSnapshot);

/** Shows the browser's own install question. */
async function installNow() {
  if (!offer) return;
  const asked = offer; offer = null; changed();
  await asked.prompt();
  if ((await asked.userChoice).outcome === "accepted") { installed = true; changed(); }
}

/** In the root layout: the service worker and the install offer. Draws nothing. */
export function PwaSetup() {
  useEffect(() => {
    const onOffer = (event: Event) => { event.preventDefault(); offer = event as InstallPrompt; changed(); };
    const onInstalled = () => { installed = true; offer = null; changed(); };
    window.addEventListener("beforeinstallprompt", onOffer);
    window.addEventListener("appinstalled", onInstalled);
    // Only in the built app: in development the code changes on every save, and kept copies would get in the way.
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      void navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => undefined);
    }
    return () => { window.removeEventListener("beforeinstallprompt", onOffer); window.removeEventListener("appinstalled", onInstalled); };
  }, []);
  return null;
}

/* ---------------------------------------------------------------- what staff see */

/** The iPhone and iPad steps. */
function AppleSteps({ onClose }: { onClose: () => void }) {
  return <Sheet title={`Install ${pwaName}`} onClose={onClose}>
    <ol className="space-y-3 text-sm">
      <li className="flex items-start gap-3"><span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-brand-soft text-brand-text"><Share className="size-4" aria-hidden /></span>
        <span className="pt-1">In Safari, tap <span className="font-semibold">Share</span> (the square with an arrow, at the bottom or top of the screen).</span></li>
      <li className="flex items-start gap-3"><span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-brand-soft text-brand-text"><SquarePlus className="size-4" aria-hidden /></span>
        <span className="pt-1">Choose <span className="font-semibold">Add to Home Screen</span>, then <span className="font-semibold">Add</span>.</span></li>
    </ol>
    <p className="mt-4 text-xs text-slate-500">{pwaName} then opens from its own icon, in its own window.</p>
    <Button type="button" onClick={onClose} className="mt-4 h-11 w-full rounded-xl">Done</Button>
  </Sheet>;
}

/** The menu's "Install app": stays available after the banner is dismissed. */
export function InstallButton({ variant }: { variant: "sidebar" | "rail" | "icon" }) {
  const { kind } = useInstall();
  const [steps, setSteps] = useState(false);
  if (kind === "none") return null;
  const open = () => kind === "prompt" ? void installNow() : setSteps(true);
  return <>
    {variant === "sidebar" && <button type="button" onClick={open} className="flex h-10 w-full items-center gap-3 rounded-lg px-3 text-sm text-slate-600 hover:bg-slate-100"><Download className="size-4" aria-hidden />Install app</button>}
    {variant === "rail" && <button type="button" onClick={open} aria-label="Install app" title="Install app" className="flex size-12 items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100"><Download className="size-5" aria-hidden /></button>}
    {variant === "icon" && <button type="button" onClick={open} aria-label="Install app" title="Install app" className="flex size-11 items-center justify-center rounded-full text-slate-600 hover:bg-slate-100"><Download className="size-5" aria-hidden /></button>}
    {steps && <AppleSteps onClose={() => setSteps(false)} />}
  </>;
}

/** Asked once after sign-in, on each device: above the phone's bottom tabs, at the lower right on wider screens. */
export function InstallBanner({ aboveTabs }: { aboveTabs: boolean }) {
  const { kind } = useInstall();
  const dismissed = useSyncExternalStore(subscribe, () => window.localStorage.getItem(dismissedKey) === "1", () => true);
  const [steps, setSteps] = useState(false);
  if (kind === "none" || dismissed) return steps ? <AppleSteps onClose={() => setSteps(false)} /> : null;
  const dismiss = () => { window.localStorage.setItem(dismissedKey, "1"); changed(); };
  return <>
    <div role="region" aria-label={`Install ${pwaName}`}
      className={cn("fixed inset-x-3 z-40 flex items-center gap-3 rounded-2xl border bg-surface p-3 shadow-lg md:inset-x-auto md:right-6 md:bottom-6 md:w-96",
        aboveTabs ? "bottom-[calc(5rem+env(safe-area-inset-bottom))]" : "bottom-[calc(0.75rem+env(safe-area-inset-bottom))]")}>
      <img src="/icons/icon-192.png" alt="" width={44} height={44} className="size-11 shrink-0 rounded-xl border" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">Install {pwaName}</p>
        <p className="text-xs text-slate-500">Opens from its own icon, quicker than the browser.</p>
      </div>
      <Button type="button" onClick={() => kind === "prompt" ? void installNow().then(dismiss) : (setSteps(true), dismiss())} className="h-10 shrink-0 rounded-xl px-3.5">Install</Button>
      <button type="button" onClick={dismiss} aria-label="Not now" title="Not now" className="-mr-1 flex size-10 shrink-0 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100"><X className="size-4" aria-hidden /></button>
    </div>
  </>;
}
