"use client";
import { cleanPhone } from "@/components/enquiries/shared";

export type Tier = { id: string; label: string; minValue: number };
export type CustomerRow = { id: string; name: string; phone: string; spend: number; lifetime: number; buys: number; last: string; cats: string[] | null; tier: string | null };
export type CustomerList = { tiers: Tier[]; summary: Array<{ tier: string | null; count: number; total: number }>; rows: CustomerRow[]; more: boolean; windowDays: number };
export type CustomerDetail = {
  customer: { id: string; name: string; phone: string };
  purchases: Array<{ id: string; value: number; categories: string[]; source: "ENQUIRY" | "WALK_IN" | "UPLOAD"; bought_at: string; sold_by: string | null; enquiry_no: number | null }>;
  /** Kept out of Meta Ads; dnc: also marked do-not-contact on an enquiry (left out of Meta either way). */
  metaOut: boolean; dnc: boolean;
};

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init ?? { cache: "no-store" });
  const payload = await response.json().catch(() => ({})) as T & { error?: string };
  if (response.status === 401) window.dispatchEvent(new Event("app-session"));
  if (!response.ok) throw new Error(payload.error ?? "Something went wrong. Try again.");
  return payload;
}
const query = (params: Record<string, string | number | undefined>) => new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== "").map(([k, v]) => [k, String(v)])).toString();

export const loadCustomers = (params: { center: string; tier?: string; category?: string; q?: string; offset?: number }) => call<CustomerList>(`/api/customers?${query(params)}`);
export const loadCustomer = (center: string, customer: string) => call<CustomerDetail>(`/api/customers?${query({ center, customer })}`);
export const loadSalePreview = (center: string, enquiryId: string) => call<{ spend: number; tiers: Array<{ label: string; minValue: number }> }>(`/api/customers?${query({ center, sale: enquiryId })}`);
export const postCustomers = <T>(body: Record<string, unknown>) => call<T>("/api/customers", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

/** The tier a spend falls in: the highest whose start it reaches. */
export const tierFor = <T extends { minValue: number }>(tiers: T[], spend: number) => [...tiers].sort((a, b) => b.minValue - a.minValue).find(t => spend >= t.minValue);
export const shortRupees = (value: number) => value >= 10_000_000 ? `₹${(value / 10_000_000).toFixed(1)}Cr` : value >= 100_000 ? `₹${(value / 100_000).toFixed(1)}L` : value >= 1000 ? `₹${(value / 1000).toFixed(1)}k` : `₹${value}`;
export const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" });
/** Today in India, as 2026-12-07. */
export const todayIst = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);

/* ---------------------------------------------------------------- reading an uploaded file */

/** A spreadsheet's first sheet as rows of text. Excel (.xlsx) is unzipped here, in the browser; nothing is uploaded. */
export async function readSheet(file: File): Promise<string[][]> {
  if (/\.csv$/i.test(file.name) || file.type === "text/csv") return parseCsv(await file.text());
  if (!/\.xlsx$/i.test(file.name)) throw new Error("Use an Excel (.xlsx) or CSV file.");
  const { unzipSync, strFromU8 } = await import("fflate");
  let files: Record<string, Uint8Array>;
  try { files = unzipSync(new Uint8Array(await file.arrayBuffer()), { filter: f => f.name === "xl/sharedStrings.xml" || /^xl\/worksheets\/sheet\d+\.xml$/.test(f.name) }); }
  catch { throw new Error("This file couldn't be opened. Save it again as .xlsx or CSV."); }
  const sheetName = Object.keys(files).filter(n => n.startsWith("xl/worksheets/")).sort((a, b) => Number(a.match(/\d+/)![0]) - Number(b.match(/\d+/)![0]))[0];
  if (!sheetName) throw new Error("This file has no sheet in it.");
  const xml = (name: string) => new DOMParser().parseFromString(strFromU8(files[name]), "application/xml");
  const shared = files["xl/sharedStrings.xml"] ? [...xml("xl/sharedStrings.xml").getElementsByTagName("si")].map(si => [...si.getElementsByTagName("t")].map(t => t.textContent ?? "").join("")) : [];
  const out: string[][] = [];
  for (const row of xml(sheetName).getElementsByTagName("row")) {
    const cells: string[] = [];
    for (const c of row.getElementsByTagName("c")) {
      const ref = c.getAttribute("r") ?? "";
      const column = ref ? [...ref.replace(/\d+/g, "")].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1 : cells.length;
      const type = c.getAttribute("t");
      const v = c.getElementsByTagName("v")[0]?.textContent ?? "";
      cells[column] = type === "s" ? shared[Number(v)] ?? "" : type === "inlineStr" ? [...c.getElementsByTagName("t")].map(t => t.textContent ?? "").join("") : v;
    }
    out.push(Array.from(cells, cell => cell ?? ""));
  }
  return out;
}

function parseCsv(text: string): string[][] {
  const rows: string[][] = []; let row: string[] = []; let cell = ""; let quoted = false;
  const input = text.replace(/^﻿/, "");
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quoted) {
      if (ch === '"' && input[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') quoted = false; else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && input[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

export type UploadRow = { line: number; name: string; phone: string; categories: string[]; value: number; date: string; problem?: string };
const headers = {
  name: /^(customer\s*)?name$/i, phone: /^(phone|mobile|number|phone\s*number|mobile\s*number|contact)$/i,
  categories: /^(categor(y|ies)|shopped\s*for|bought)$/i, value: /^(amount|value|spent|spend|total|price)(\s*\(.*\))?$/i, date: /^(date|bought\s*on|purchase\s*date)$/i,
};
/** Spreadsheet rows to customer rows, each checked the way the server will check it. */
/** Numbers without a + are read in the center's `country`. */
export function readUploadRows(sheet: string[][], categories: Array<{ name: string }>, today = todayIst(), country = "IN"): { rows: UploadRow[]; missing: string[] } {
  const head = (sheet[0] ?? []).map(h => h.trim());
  const at = Object.fromEntries(Object.entries(headers).map(([key, pattern]) => [key, head.findIndex(h => pattern.test(h))])) as Record<keyof typeof headers, number>;
  const missing = (["phone", "categories", "value"] as const).filter(key => at[key] < 0).map(key => ({ phone: "phone", categories: "category", value: "amount" })[key]);
  if (missing.length) return { rows: [], missing };
  const known = new Map(categories.map(c => [c.name.toLowerCase(), c.name]));
  const rows: UploadRow[] = [];
  sheet.slice(1).forEach((cells, index) => {
    const get = (key: keyof typeof headers) => at[key] >= 0 ? String(cells[at[key]] ?? "").trim() : "";
    if (!cells.some(c => String(c).trim())) return;
    const problems: string[] = [];
    const phone = cleanPhone(get("phone"), country);
    if (!phone) problems.push("phone number isn't valid");
    const named = get("categories").split(/[,;|/]/).map(c => c.trim()).filter(Boolean);
    const matched = named.map(c => known.get(c.toLowerCase()));
    if (!named.length) problems.push("no category");
    else if (matched.some(m => !m)) problems.push(`unknown category: ${named.filter((_, i) => !matched[i]).join(", ")}`);
    const value = Number(get("value").replace(/[₹,\s]|rs\.?|inr/gi, ""));
    if (!Number.isInteger(value) || value <= 0) problems.push("amount must be whole rupees");
    const date = readDate(get("date"), today);
    if (!date) problems.push("date isn't valid (use 07/12/2026)");
    else if (date > today) problems.push("date is in the future");
    rows.push({ line: index + 2, name: get("name").slice(0, 80), phone: phone ?? get("phone"), categories: matched.filter(Boolean) as string[], value, date: date ?? "", problem: problems.join("; ") || undefined });
  });
  return { rows, missing: [] };
}

/** 07/12/2026 or 7-12-2026 (day first, as in India), 2026-12-07, or an Excel date number. Empty means today. */
function readDate(text: string, today: string) {
  if (!text) return today;
  let y: number, m: number, d: number;
  const iso = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/); const dmy = text.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);
  if (iso) [y, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  else if (dmy) [d, m, y] = [Number(dmy[1]), Number(dmy[2]), Number(dmy[3]) < 100 ? 2000 + Number(dmy[3]) : Number(dmy[3])];
  else if (/^\d{5}(\.\d+)?$/.test(text)) { const at = new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(text)) * 86_400_000); [y, m, d] = [at.getUTCFullYear(), at.getUTCMonth() + 1, at.getUTCDate()]; }
  else return null;
  const at = new Date(Date.UTC(y, m - 1, d));
  if (at.getUTCFullYear() !== y || at.getUTCMonth() !== m - 1 || at.getUTCDate() !== d || y < 2000) return null;
  return at.toISOString().slice(0, 10);
}

/** A ready-to-fill file, made in the browser (no download from the server). */
export function downloadTemplate(categories: Array<{ name: string }>) {
  const example = categories.slice(0, 2).map(c => c.name).join(", ") || "Frocks";
  const csv = `name,phone,category,amount,date\r\nPriya Nair,9876543210,"${example.replace(/"/g, '""')}",2450,${todayIst().split("-").reverse().join("/")}\r\n`;
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv" }));
  link.download = "customers-template.csv"; link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
