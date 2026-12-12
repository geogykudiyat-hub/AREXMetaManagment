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
  tax_percent: number; tax_included: boolean; tax_from_invoice: boolean; invoice_tax_percent: number | null; invoice_date: string | null; margin_percent: number | null;
};

export const money = (minor: number | string, currency = "INR") =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency, maximumFractionDigits: 0 }).format(Number(minor) / 100);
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

/** Meta's audience labels (lib/meta-lists.ts metaLabels), with Meta's meaning and who the app puts in each. */
export type MetaLabel = "HIGH_VALUE_CUSTOMERS" | "LOW_VALUE_CUSTOMERS" | "AT_RISK" | "DISENGAGED" | "GENERAL_CUSTOMERS" | "QUALIFIED_LEADS" | "DISQUALIFIED_LEADS" | "ENGAGED_USERS";
export const labelInfo: Record<MetaLabel, { group: "customers" | "engaged"; word: string; meta: string; rule: string; tiers?: boolean }> = {
  HIGH_VALUE_CUSTOMERS: { group: "customers", word: "High value", meta: "Customers you consider valuable to your business", rule: "Bought in the period and spent at least the center's top value tier", tiers: true },
  LOW_VALUE_CUSTOMERS: { group: "customers", word: "Low value", meta: "Customers of low value to your business", rule: "Bought in the period but spent less than the center's second value tier", tiers: true },
  AT_RISK: { group: "customers", word: "At risk", meta: "Customers showing signs of drifting away", rule: "Bought twice or more, but nothing in the last 3 months" },
  DISENGAGED: { group: "customers", word: "Disengaged", meta: "Customers who haven't bought recently", rule: "Bought before, but nothing in the period" },
  GENERAL_CUSTOMERS: { group: "customers", word: "General customers", meta: "Your existing customers", rule: "Everyone who bought in the period" },
  QUALIFIED_LEADS: { group: "engaged", word: "Qualified leads", meta: "Leads that meet your qualification criteria", rule: "Open Hot or Related enquiries in the period that haven't bought" },
  DISQUALIFIED_LEADS: { group: "engaged", word: "Disqualified leads", meta: "Leads that don't meet your criteria", rule: "Enquiries in the period closed as not qualified or false, or marked Just looking" },
  ENGAGED_USERS: { group: "engaged", word: "Enquired, didn't buy", meta: "People who showed interest but aren't customers", rule: "Anyone who enquired in the period and hasn't bought" },
};
export const periodWords: Record<number, string> = { 90: "3 months", 180: "6 months", 365: "12 months", 730: "2 years" };
