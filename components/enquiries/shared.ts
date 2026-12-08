"use client";
import { useEffect, useState } from "react";
import { noteVersion } from "@/components/app-update";
import type { Label } from "@/lib/enquiry-schedule";
export type { Label } from "@/lib/enquiry-schedule";
export { falseTypes, labelStage, lostReasons } from "@/lib/enquiry-schedule";

/** One row of a list (enquiries.enq_row): only what a card shows. */
export type EnquiryRow = {
  id: string; no: number; phone: string; name?: string; source: string; categories: string[]; label?: Label; stage: number;
  status: Status; owner: string; center?: string; track: string; tried: number; due_at?: string; due_end?: string; created_at: string;
  ask?: boolean; back?: boolean; dnc?: boolean; contacted?: boolean; items?: Array<[string, string, string, string]>;
};
export type EnquiryList = { rows: EnquiryRow[]; contact?: Record<string, number>; added?: Record<string, number> };
export type Item = { id: string; name: string; colour?: string; size?: string; category?: string; product_id?: string; result: string; why?: string; qty?: number; price?: number; suggest?: string };
/** Everything one enquiry's page shows (enquiries.enq_get). */
export type Enquiry = Omit<EnquiryRow, "items" | "owner" | "tried" | "ask" | "back"> & {
  owner_id: string; center_id?: string; version: number; tries: number[]; replies: number; first_contact_at?: string; qualified_at?: string; closed_at?: string;
  return_track?: string; cycle_at?: string;
  ask_loss?: boolean; stock_back_at?: string; lost_reason?: string; lost_detail?: string; false_type?: string; won_value?: number; meta_out?: boolean;
  assigned_by?: string; items: Item[]; events: Array<[string, string | null, string, string]>;
};
export type Status = "OPEN" | "WON" | "LOST" | "UNQUALIFIED" | "FALSE" | "NOREPLY";
export type SaveResult = { version?: number; conflict?: boolean; taken?: boolean; gone?: boolean };

/** Calls one enquiries function through the server, which decides what this person may see and do. */
export async function enq<T>(fn: string, input: Record<string, unknown> = {}): Promise<T> {
  const response = await fetch("/api/enquiries", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ fn, input }) });
  noteVersion(response);
  const payload = await response.json().catch(() => ({})) as { result?: T; error?: string };
  if (response.status === 401) window.dispatchEvent(new Event("app-session"));
  if (!response.ok) throw new Error(payload.error ?? "Something went wrong. Try again.");
  return payload.result as T;
}

/**
 * Staff names by id, loaded once per person (the browser keeps them for 10 minutes). The address carries the person's
 * id, so on a shared device the browser never hands one person's list to the next who signs in.
 */
let staffNames: Promise<Map<string, string>> | null = null;
let staffFor: number | null = null;
export function useStaff(userId: number) {
  const [names, setNames] = useState<Map<string, string>>(new Map());
  useEffect(() => {
    if (staffFor !== userId) { staffNames = null; staffFor = userId; }
    staffNames ??= fetch(`/api/staff?for=${userId}`).then(r => r.ok ? r.json() : { staff: [] }).then((d: { staff: [string, string][] }) => new Map(d.staff)).catch(() => { staffNames = null; return new Map(); });
    let live = true; void staffNames.then(m => { if (live) setNames(m); }); return () => { live = false; };
  }, [userId]);
  return names;
}

export const enquiryNo = (no: number) => `ENQ${String(no).padStart(4, "0")}`;

/** 9876543210 or +447700900123, from whatever was typed or pasted. Null when it isn't a phone number. */
export function cleanPhone(input: string) {
  const plus = input.trim().startsWith("+"); const digits = input.replace(/\D/g, "");
  if (!plus && digits.length === 10) return digits;
  if ((plus || digits.length === 12) && digits.startsWith("91") && digits.length === 12) return digits.slice(2);
  if (plus && /^[1-9]\d{6,14}$/.test(digits)) return `+${digits}`;
  return null;
}
export const showPhone = (phone: string) => phone.startsWith("removed:") ? "Number removed" : /^\d{10}$/.test(phone) ? `${phone.slice(0, 5)} ${phone.slice(5)}` : phone;
export const telLink = (phone: string) => `tel:${/^\d{10}$/.test(phone) ? `+91${phone}` : phone}`;
export const whatsAppLink = (phone: string) => `https://wa.me/${/^\d{10}$/.test(phone) ? `91${phone}` : phone.replace(/\D/g, "")}`;

const ist = { timeZone: "Asia/Kolkata" } as const;
const dayKey = (d: Date) => d.toLocaleDateString("en-CA", ist);
/** "Today 3:40 pm", "Tomorrow 10:00 am", "Mon 12 Dec". */
export function when(iso?: string) {
  if (!iso) return "";
  const d = new Date(iso); const now = new Date();
  const time = d.toLocaleTimeString("en-IN", { ...ist, hour: "numeric", minute: "2-digit" });
  if (dayKey(d) === dayKey(now)) return `Today ${time}`;
  if (dayKey(d) === dayKey(new Date(now.getTime() + 86_400_000))) return `Tomorrow ${time}`;
  if (dayKey(d) === dayKey(new Date(now.getTime() - 86_400_000))) return `Yesterday ${time}`;
  return d.toLocaleDateString("en-IN", { ...ist, weekday: "short", day: "numeric", month: "short" });
}

/** Where an open enquiry stands with its next contact, as the database works it out (enq_call_state). */
export function callState(e: { status: string; dnc?: boolean; ask?: boolean; ask_loss?: boolean; back?: boolean; stock_back_at?: string; due_at?: string; due_end?: string }) {
  if (e.status !== "OPEN" || e.dnc) return null;
  if (e.ask || e.ask_loss || e.back || e.stock_back_at) return "due";
  if (!e.due_at) return null;
  const now = Date.now();
  if (e.due_end && Date.parse(e.due_end) <= now) return "over";
  if (Date.parse(e.due_at) <= now) return "due";
  return dayKey(new Date(e.due_at)) === dayKey(new Date()) ? "later" : "planned";
}
export const stateStyle: Record<string, [string, string]> = {
  over: ["Overdue", "bg-rose-100 text-rose-800"],
  due: ["Due now", "bg-amber-100 text-amber-900"],
  later: ["Later today", "bg-brand-soft text-brand-text"],
  planned: ["Planned", "bg-slate-100 text-slate-700"],
};

export const sources: Record<string, string> = { AD: "Ad", REFERRED: "Referred", SOCIAL: "Social media", OTHER: "Other" };
/** A connected call's label; an open enquiry with none is New. */
export const labels: Record<Label, string> = { hot: "Hot lead", related: "Related lead", just: "Just enquiry" };
export const labelStyle: Record<Label | "new", string> = { hot: "bg-rose-100 text-rose-800", related: "bg-amber-100 text-amber-900", just: "bg-sky-100 text-sky-900", new: "bg-violet-100 text-violet-800" };
export const statuses: Record<Status, string> = { OPEN: "Open", WON: "Won", LOST: "Lost", UNQUALIFIED: "Not qualified", FALSE: "False lead", NOREPLY: "Unreachable" };
export const itemResults: Record<string, string> = { ASKED: "Asked", BOUGHT: "Bought", DIFFERENT: "Bought something else", CANT: "Couldn't get it", CHOSE: "Chose not to", WAITING: "Waiting for stock", QUIET: "Went quiet" };

/**
 * The stage path shown on every enquiry: five steps over the database's stage number (1–6), set by the labels
 * (lib/enquiry-schedule.ts labelStage). Stage 5 isn't used here, so it reads as Hot lead; a sale (stage 6, Won) is last.
 */
export const stageSteps = ["New", "Just enquiry", "Related lead", "Hot lead", "Sold"] as const;
export function stageStep(e: { stage: number; status: string; label?: string | null }) {
  if (e.status === "WON") return 5;
  // An open enquiry gets its label from a connected call; until then it is New, whatever stage it reached before.
  if (e.status === "OPEN" && !e.label) return 1;
  return Math.max(1, Math.min(4, e.stage));
}
