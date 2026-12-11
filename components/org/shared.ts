"use client";
import { useEffect, useState } from "react";
import type { ThemeKey } from "@/lib/themes";
import { calendarWith, type CallWindow, type Calendar, type DayOff } from "@/lib/enquiry-schedule";

/** What /api/org answers: cut on the server to what this person may see. */
export type Institution = { id: string; name: string };
export type Org = {
  /** The person's own institution (an administrator's only when there is just one). */
  institution: null | Institution;
  /** Administrators: every institution. Staff: their own. */
  institutions: Institution[];
  /** Each center's categories (staff: only the active ones of their own centers). */
  categories: Array<{ id: string; centerId: string; name: string; active: boolean }>;
  centers: CenterSummary[];
  /** Closed days and staff absences that haven't ended, at the centers this person sees. */
  daysOff: DayOff[];
  me: { admin: boolean; manages: boolean };
  /** Administrators: deleted in the last `days` days, still restorable. */
  deleted: null | {
    days: number;
    institutions: Array<{ id: string; name: string; deletedAt: string }>;
    centers: Array<{ id: string; name: string; institution: string; deletedAt: string }>;
  };
};
export type CenterSummary = {
  id: string; institutionId: string; name: string; code: string; role: "admin" | "manager" | "sales";
  /** Two-letter code of the center's country: its phone boxes start on that dialling code. */
  country?: string;
  /** The center's own logo (none: the app's logo). */
  logoHash: string | null;
  /** Its colour theme (lib/themes.ts). */
  theme: ThemeKey;
  /** When the center takes calls (lib/enquiry-schedule.ts Calendar). */
  callDays?: number[]; callWindows?: CallWindow[];
  /** The ad account the center sends to (administrators only). */
  metaStore?: string | null;
  // Only for those who manage the center.
  city?: string; active?: boolean; staff?: number; managers?: number; tiers?: number;
};
export type CenterDetail = {
  center: { id: string; institutionId: string; name: string; code: string; city: string; address: string; phone: string; gstNo: string; country: string; active: boolean; logoHash: string | null; theme: ThemeKey; callDays: number[]; callWindows: CallWindow[] };
  daysOff: DayOff[];
  categories: Array<{ id: string; name: string; active: boolean }>;
  tiers: Array<{ id: string; label: string; minValue: number }>;
  staff: Array<{ id: number; name: string; email: string; phone: string | null; role: "manager" | "sales"; lastSignInAt: string | null; mustChangePassword: boolean; active: boolean; deactivatedAt: string | null; me: boolean }>;
  canManageManagers: boolean;
  /** [spend, number of customers] over the last 12 months; lists and ready only for administrators. */
  meta: { spends: Array<[number, number]>; ready?: boolean; lists?: Array<{ id: string; kind: "TIER" | "VALUE"; tierId: string | null; enabled: boolean; sent: number; syncedAt: string | null; failed: boolean; note: string | null }> };
};
export type OrgChange = Record<string, unknown> & { action: string };

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init ?? { cache: "no-store" });
  const payload = await response.json().catch(() => ({})) as T & { error?: string };
  if (response.status === 401) window.dispatchEvent(new Event("app-session"));
  if (!response.ok) throw new Error(payload.error ?? "Something went wrong. Try again.");
  return payload;
}

/** Saves one change. A new or reset password comes back here, once. */
export async function orgSave(change: OrgChange) {
  const result = await call<{ password?: string; id?: string; centerId?: string; moved?: number }>("/api/org", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(change) });
  orgChanged();
  return result;
}
export const loadCenter = (id: string) => call<{ detail: CenterDetail }>(`/api/org?center=${encodeURIComponent(id)}`).then(r => r.detail);

/** One request for the whole app, shared by every screen, until something is saved or it gets old. */
let orgRequest: Promise<Org | null> | null = null;
let orgLoadedAt = 0;
const loadOrg = () => (orgRequest ??= (orgLoadedAt = Date.now(), call<{ org: Org }>("/api/org").then(r => r.org).catch(() => { orgRequest = null; return null; })));
export function orgChanged() { orgRequest = null; window.dispatchEvent(new Event("org-changed")); }
/**
 * Call hours and days off another manager saved reach this device when it asks again: before scheduling a call
 * (outcome window, new enquiry) and when the app comes back to the front, once the copy is over 5 minutes old. One
 * small request then, rather than one on every pulse.
 */
const orgMaxAge = 5 * 60_000;
export function refreshOrgIfOld() { if (orgRequest && Date.now() - orgLoadedAt > orgMaxAge) orgChanged(); }
// Signing in or out (sessionChanged) may mean someone else: their own org data is fetched, never the last person's.
if (typeof window !== "undefined") {
  window.addEventListener("app-session", () => { orgRequest = null; });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") refreshOrgIfOld(); });
}

export function useOrg() {
  const [org, setOrg] = useState<Org | null>(null);
  useEffect(() => {
    let live = true;
    const load = () => void loadOrg().then(next => { if (live && next) setOrg(next); });
    load();
    window.addEventListener("org-changed", load);
    return () => { live = false; window.removeEventListener("org-changed", load); };
  }, []);
  return org;
}

/** A center's logo. ?v= is the picture's hash, so the browser keeps it for a year and asks again only when it changes. */
export const logoUrl = (hash: string, centerId: string) => `/api/org/logo?c=${centerId}&v=${hash}`;
/** A center's categories. */
export const categoriesOf = (org: Org, centerId: string | undefined) => org.categories.filter(c => c.centerId === centerId);
/** The calendar an enquiry's calls follow: its center's hours and closed days, and its handler's days away. */
export function calendarFor(org: Org | null, centerId?: string | null, ownerId?: string | number | null): Calendar {
  const center = org?.centers.find(c => c.id === centerId);
  return calendarWith(center?.callDays && center.callWindows ? { days: center.callDays, windows: center.callWindows } : undefined, org?.daysOff ?? [], centerId, ownerId);
}
export const rupees = (value: number) => "₹" + value.toLocaleString("en-IN");
export const field = "h-11 text-base sm:text-sm";
export const errorText = (error: unknown, fallback = "Couldn't save.") => error instanceof Error ? error.message : fallback;

/**
 * Shrinks a picture in the browser so its longest side is at most 256 px (WebP, or PNG where the browser can't make
 * WebP), keeping its real shape, so at most 64 KB is uploaded and served. Any picture the browser can open works, SVG
 * included: it is redrawn, never stored as is. An SVG with no width and height of its own is sized from its viewBox
 * (some browsers otherwise guess 300 × 150 and cut the logo off).
 */
export async function shrinkLogo(file: File): Promise<string> {
  const longest = 256;
  const svg = file.type === "image/svg+xml" || /\.svg$/i.test(file.name);
  let source: Blob = file;
  if (svg) {
    // Give the drawing a real size in its own shape, from its viewBox, before the browser opens it.
    const text = await file.text();
    const box = text.match(/<svg\b[^>]*\bviewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i);
    if (box && Number(box[1]) > 0 && Number(box[2]) > 0) {
      const fit = longest / Math.max(Number(box[1]), Number(box[2]));
      const size = `width="${Math.round(Number(box[1]) * fit)}" height="${Math.round(Number(box[2]) * fit)}"`;
      source = new Blob([text.replace(/<svg\b[^>]*>/i, tag => tag.replace(/\s(width|height)\s*=\s*(["'])[^"']*\2/gi, "").replace(/^<svg/i, `<svg ${size}`))], { type: "image/svg+xml" });
    }
  }
  const url = URL.createObjectURL(source);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image(); img.onload = () => resolve(img); img.onerror = () => reject(new Error("That picture couldn't be opened.")); img.src = url;
    });
    const width = image.naturalWidth || longest, height = image.naturalHeight || longest;
    // Drawn once at a working size, then cut to what's actually drawn: empty, white or see-through margins are trimmed,
    // so the logo fills its tile instead of sitting small in the middle.
    const work = document.createElement("canvas");
    const workScale = svg ? 1024 / Math.max(width, height) : Math.min(1024 / Math.max(width, height), 1);
    work.width = Math.max(1, Math.round(width * workScale)); work.height = Math.max(1, Math.round(height * workScale));
    const wctx = work.getContext("2d", { willReadFrequently: true })!;
    wctx.drawImage(image, 0, 0, work.width, work.height);
    const box = drawnArea(wctx.getImageData(0, 0, work.width, work.height));
    const pad = Math.round(Math.max(box.w, box.h) * 0.04);
    const sx = Math.max(0, box.x - pad), sy = Math.max(0, box.y - pad);
    const sw = Math.min(work.width - sx, box.w + pad * 2), sh = Math.min(work.height - sy, box.h + pad * 2);
    // At most 256 px on the longest side; never made larger than the original picture.
    const scale = Math.min(longest / Math.max(sw, sh), svg ? Infinity : 1 / workScale);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(sw * scale));
    canvas.height = Math.max(1, Math.round(sh * scale));
    canvas.getContext("2d")!.drawImage(work, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.9, 0.75, 0.6]) {
      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/webp", quality));
      if (blob && blob.size <= 64 * 1024) {
        const data = await new Promise<string>(resolve => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.readAsDataURL(blob); });
        return data.slice(data.indexOf(",") + 1);
      }
    }
    throw new Error("This picture is too detailed to make small enough. Try a simpler logo.");
  } finally { URL.revokeObjectURL(url); }
}

/** The part of a picture that isn't background (see-through, or near-white): its bounding box. Whole picture if blank. */
function drawnArea({ data, width, height }: ImageData) {
  let top = height, left = width, right = -1, bottom = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const background = data[i + 3] < 16 || (data[i] > 245 && data[i + 1] > 245 && data[i + 2] > 245);
      if (background) continue;
      if (x < left) left = x; if (x > right) right = x; if (y < top) top = y; if (y > bottom) bottom = y;
    }
  }
  return right < 0 ? { x: 0, y: 0, w: width, h: height } : { x: left, y: top, w: right - left + 1, h: bottom - top + 1 };
}
