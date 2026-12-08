"use client";
import { useEffect, useRef, useState } from "react";
import { applyTheme } from "@/components/theme";

/** An administrator's chosen institution and center (null institution: all). Only administrators have one. */
export type AdminView = { chosen: boolean; institutionId: string | null; centerId: string | null };
export type SessionUser = { id: number; fullName: string; email: string; role: string; mustChangePassword?: boolean; view?: AdminView };
type SessionCheck = { status: number; body?: { user: SessionUser; expiresAt: string | null } };

/** While someone clicks, types or scrolls, the server is told at most this often, which keeps their session going. */
const activeEveryMs = 5 * 60_000;
/** Coming back to the tab checks the session again, but at most this often, so tab-switching does not hit the server each time. */
const recheckEveryMs = 60_000;
const useEvents = ["pointerdown", "keydown", "wheel", "touchstart"] as const;
/** Set while this person signs out on purpose, so the sign-in page does not say the session ended on its own. */
let signingOut = false;

async function checkSession(active = false): Promise<SessionCheck> {
  const response = await fetch(active ? "/api/session?active=1" : "/api/session", { cache: "no-store" });
  return { status: response.status, body: response.ok ? await response.json() : undefined };
}

/**
 * The signed-in person. A session ends after 12 hours with nobody using the app, or when the password changes; the
 * screen then goes back to sign-in and `signedOut` turns true. `watch` (used once, by the page) tells the server about
 * use and signs out at the end time without waiting for a click.
 */
export function useSession({ watch = false }: { watch?: boolean } = {}) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [signedOut, setSignedOut] = useState(false);
  const [loading, setLoading] = useState(true);
  const current = useRef<SessionUser | null>(null);
  useEffect(() => {
    let live = true; let endTimer: number | undefined; let toldServer = Date.now(); let lastCheck = 0;
    const checkAt = (expiresAt: string | null) => {
      window.clearTimeout(endTimer);
      if (watch && expiresAt) endTimer = window.setTimeout(() => load(), Math.max(60_000, Date.parse(expiresAt) - Date.now() + 1000));
    };
    const load = (active = false) => { lastCheck = Date.now(); checkSession(active).then(({ status, body }) => {
      if (!live) return;
      if (body) { current.current = body.user; setUser(body.user); setSignedOut(false); setLoading(false); checkAt(body.expiresAt); return; }
      if (status !== 401) { setLoading(false); return; }
      window.clearTimeout(endTimer);
      setSignedOut(Boolean(current.current) && !signingOut); signingOut = false;
      current.current = null; setUser(null); setLoading(false);
    }).catch(() => { if (live) setLoading(false); }); };
    const onUse = () => { if (!current.current || Date.now() - toldServer < activeEveryMs) return; toldServer = Date.now(); load(true); };
    const onVisible = () => { if (document.visibilityState === "visible" && Date.now() - lastCheck >= recheckEveryMs) load(); };
    const onSession = () => { toldServer = Date.now(); load(); };
    load();
    window.addEventListener("app-session", onSession); document.addEventListener("visibilitychange", onVisible);
    if (watch) for (const name of useEvents) window.addEventListener(name, onUse, { capture: true, passive: true });
    return () => {
      live = false; window.clearTimeout(endTimer);
      window.removeEventListener("app-session", onSession); document.removeEventListener("visibilitychange", onVisible);
      for (const name of useEvents) window.removeEventListener(name, onUse, { capture: true });
    };
  }, [watch]);
  return { user, signedOut, loading };
}

/** Tells every useSession on the page to check again (after signing in or out). */
export const sessionChanged = () => window.dispatchEvent(new Event("app-session"));

export async function signOut() {
  signingOut = true;
  // The next person to sign in on this device starts in the AREX colours, not this person's center's.
  applyTheme(null);
  // A remembered Call tap is this person's (components/enquiries/pending-call.ts).
  try { localStorage.removeItem("arex-pending-call"); } catch { /* private mode */ }
  await fetch("/api/session", { method: "DELETE" }).catch(() => undefined);
  sessionChanged();
}
