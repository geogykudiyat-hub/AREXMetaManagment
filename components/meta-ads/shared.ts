"use client";

/** Calls to /api/meta-ads. What comes back is cut on the server to what this person may see; never a Meta key. */
export class MetaError extends Error { constructor(message: string, public field?: string) { super(message); } }

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init ?? { cache: "no-store" });
  const payload = await response.json().catch(() => ({})) as T & { error?: string; field?: string };
  if (response.status === 401) window.dispatchEvent(new Event("app-session"));
  if (!response.ok) throw new MetaError(payload.error ?? "Something went wrong. Try again in a minute.", payload.field);
  return payload;
}

export const metaGet = <T>(view: string, params: Record<string, string | number | undefined> = {}) => {
  const query = new URLSearchParams({ view });
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") query.set(k, String(v));
  return call<T>(`/api/meta-ads?${query}`);
};
export const metaPost = <T = { result: unknown }>(change: Record<string, unknown>) =>
  call<T>("/api/meta-ads", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(change) });

export type MetaCenter = { id: string; name: string; code: string; institution: string; storeId: string | null; account: string | null; state: "none" | "off" | "on" };

export type Store = {
  store_id: string; name: string; send_enabled: boolean; enabled_at: string | null; ad_account_id: string | null; offline_dataset_id: string | null;
  key_saved: boolean; offline_key_saved_at: string | null; audience_enabled: boolean; audience_name: string; audience_who: "ALL" | "ADS";
  audience_made: boolean; lookalike: boolean; audience_synced_at: string | null; audience_attempted_at: string | null; audience_failed: boolean;
  audience_count: number; audience_added: number; audience_removed: number; audience_note: string | null; lookalike_tried_at: string | null;
  lookalike_note: string | null; sender_ran_at: string | null;
};

export const money = (minor: number | string, currency = "INR") =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency, maximumFractionDigits: 0 }).format(Number(minor) / 100);
export const rupeesOf = (value: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(value);
export const when = (at: string | null | undefined) => at ? new Date(at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "never";
export function ago(at: string | null | undefined) {
  if (!at) return "never";
  const minutes = Math.round((Date.now() - new Date(at).getTime()) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  return hours < 24 ? `${hours} h ago` : `${Math.round(hours / 24)} d ago`;
}
export const statusWords: Record<string, string> = { sent: "Sent to Meta", waiting: "Waiting to send", held: "On hold", refused: "Refused by Meta", unconfirmed: "Not confirmed" };
export const statusTone: Record<string, string> = {
  sent: "bg-emerald-50 text-emerald-800", waiting: "bg-sky-50 text-sky-800", held: "bg-amber-50 text-amber-900", refused: "bg-rose-50 text-rose-800", unconfirmed: "bg-amber-50 text-amber-900",
};
export const stageWords = { first_order: "First order from an ad", repeat_order: "Repeat order from an ad" } as const;
