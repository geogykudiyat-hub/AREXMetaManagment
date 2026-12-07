"use client";
import { useEffect, useSyncExternalStore } from "react";
import { RefreshCw } from "lucide-react";

/*
 * New versions (design option C). Every /api answer carries the live build's version (X-App-Version, next.config.ts);
 * the 30 s pulse is one of them, so no extra request is made. When it differs from the version this screen was built
 * with, or the screen fails to load a piece of code a new build has replaced, an update is ready:
 *   * a reload icon appears beside the bell (only then);
 *   * the next tap on a link inside the app loads that page fresh instead of switching screens in place, so the update
 *     arrives at a moment when nothing is half-typed. Nothing ever reloads on its own while someone is working.
 */

const mine = process.env.NEXT_PUBLIC_APP_VERSION;
let ready = false;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const markReady = () => { if (ready) return; ready = true; listeners.forEach(l => l()); };

/** Called with each /api answer the app reads. */
export function noteVersion(response: Response) {
  const live = response.headers.get("X-App-Version");
  if (live && mine && live !== mine) markReady();
}

export const useUpdateReady = () => useSyncExternalStore(subscribe, () => ready, () => false);

/** Loading a replaced piece of code fails once a new build is live. */
const staleCode = (reason: unknown) => {
  const text = reason instanceof Error ? `${reason.name} ${reason.message}` : String(reason ?? "");
  return /ChunkLoadError|Loading chunk|Failed to fetch dynamically imported module|Importing a module script failed/i.test(text);
};

/** The reload icon (only when an update is ready), and update-on-tap. Placed in the header, beside the bell. */
export function UpdateButton() {
  const update = useUpdateReady();

  useEffect(() => {
    const onError = (event: ErrorEvent) => { if (staleCode(event.error ?? event.message)) markReady(); };
    const onRejection = (event: PromiseRejectionEvent) => { if (staleCode(event.reason)) markReady(); };
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => { window.removeEventListener("error", onError); window.removeEventListener("unhandledrejection", onRejection); };
  }, []);

  useEffect(() => {
    if (!update) return;
    // Before the app's own link handling: an ordinary tap on a link to another page of the app loads it fresh.
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = (event.target as Element | null)?.closest?.("a[href]");
      if (!(link instanceof HTMLAnchorElement) || link.target === "_blank" || link.hasAttribute("download")) return;
      const url = new URL(link.href, location.href);
      if (url.origin !== location.origin || url.pathname.startsWith("/api/")) return;
      event.preventDefault(); event.stopPropagation();
      location.assign(url.href);
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [update]);

  if (!update) return null;
  return <button type="button" onClick={() => location.reload()} aria-label="Update ready: reload to get the latest version" title="Update ready: tap to update"
    className="relative flex size-11 items-center justify-center rounded-full text-brand-text hover:bg-brand-softer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40">
    <RefreshCw className="size-5" aria-hidden />
    <span className="absolute top-2 right-2 size-2.5 rounded-full bg-brand ring-2 ring-surface" aria-hidden />
  </button>;
}
