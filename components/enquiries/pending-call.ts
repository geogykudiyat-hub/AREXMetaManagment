import type { Channel, Label } from "@/lib/enquiry-schedule";

/**
 * A Call or WhatsApp tap, remembered on this device for 12 hours: phones often reload the app while the dialler or
 * WhatsApp is in front, and the outcome window then comes back by itself. Holds the enquiry's id and number only,
 * never a phone number. Forgotten when the window is saved or closed, and on signing out.
 */
export type PendingCall = { id: string; no: number; channel: Channel; at: number; preset?: { label?: Label | "notint" | "false"; connected?: boolean } };
const key = "arex-pending-call";
const keepMs = 12 * 3600_000;

export function readPendingCall(): PendingCall | null {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? "null") as PendingCall | null;
    if (!value || typeof value.id !== "string" || Date.now() - value.at > keepMs) { localStorage.removeItem(key); return null; }
    return value;
  } catch { return null; }
}
export function forgetPendingCall() { try { localStorage.removeItem(key); } catch { /* private mode */ } }

/** Opens the outcome window (OutcomeHost in the app frame). `dialled`: a real tap on Call or WhatsApp, so it's remembered. */
export function openOutcome(call: Omit<PendingCall, "at">, dialled = false) {
  const pending = { ...call, at: Date.now() };
  if (dialled) try { localStorage.setItem(key, JSON.stringify(pending)); } catch { /* private mode: it still opens now */ }
  window.dispatchEvent(new CustomEvent<PendingCall>("call-outcome", { detail: pending }));
}
