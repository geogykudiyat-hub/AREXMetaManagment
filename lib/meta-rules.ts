import { createHash } from "node:crypto";

/**
 * Every Meta Ads rule that needs no database or network, so it can be tested directly (lib/meta-rules.test.ts):
 * which phone numbers can be sent, the exact shape of a Purchase event, what each answer from Meta means, the
 * Lookalike spec, the per-advert figures, and cutting secrets out of text.
 */

export const graphVersion = "v27.0";
/** Meta refuses events older than this. */
export const maxEventAgeDays = 7;
export const maxTries = 5;
/** Meta needs this many people in a customer list before it makes a Lookalike or shows ads to it. */
export const lookalikeMinimum = 100;

const sha256 = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");

/**
 * The phone as Meta wants it before hashing: digits with the country code. Phones are stored as customers' are:
 * `9876543210` in India, `+447700900123` abroad. Anything else is not sent.
 */
export function metaPhone(stored: string) {
  if (/^\d{10}$/.test(stored)) return "91" + stored;
  if (/^\+[1-9]\d{6,14}$/.test(stored)) return stored.slice(1);
  return null;
}
export const phoneHash = (stored: string) => { const p = metaPhone(stored); return p ? sha256(p) : null; };
/** Lowercase two-letter country code; only Indian numbers have a known country, so others send none. */
export const countryHash = (stored: string) => /^\d{10}$/.test(stored) ? sha256("in") : null;

export type ResultForEvent = { id: string; stage: "first_order" | "repeat_order"; value_minor: number; currency: string; occurred_at: string | Date; phone_hash: string; country_hash: string | null };

/** The one Purchase event for a result. Nothing else is ever added: no name, product, note or address. */
export function purchaseEvent(result: ResultForEvent, now = Date.now()) {
  const at = Math.min(new Date(result.occurred_at).getTime(), now); // a phone clock running fast gives a future time
  return {
    event_name: "Purchase",
    event_id: result.id,
    event_time: Math.floor(at / 1000),
    action_source: "chat",
    user_data: { ph: [result.phone_hash], ...(result.country_hash ? { country: [result.country_hash] } : {}) },
    custom_data: { currency: result.currency, value: Math.max(0, Number(result.value_minor)) / 100, content_name: result.stage === "first_order" ? "First order" : "Repeat order" },
  };
}

/** A test Lead that Meta never counts (it carries the test code), with a dummy scrambled phone. */
export function testEvent(now = Date.now()) {
  return { event_name: "Lead", event_id: `test-${now}`, event_time: Math.floor(now / 1000), action_source: "chat", user_data: { ph: [sha256("910000000000")] } };
}

export type Outcome = { status: "sent" | "waiting" | "refused" | "unconfirmed"; note?: string; countTry: boolean };
const retryCodes = new Set([1, 2, 4, 17, 32, 341, 613]);

/** What Meta's answer (or the lack of one) means for a result that was on its way. */
export function outcomeOf(answer: { http?: number; error?: { code?: number; message?: string; error_user_msg?: string } | null; network?: "not_opened" | "dropped" }, attempts: number): Outcome {
  if (answer.network === "not_opened") return { status: "waiting", countTry: false };
  if (answer.network === "dropped") return { status: "unconfirmed", note: "The connection dropped after sending, so Meta may already have it. It was not sent again.", countTry: true };
  if (answer.http && answer.http >= 200 && answer.http < 300) return { status: "sent", countTry: true };
  const words = (answer.error?.error_user_msg || answer.error?.message || `Meta answered ${answer.http ?? "nothing"}`).slice(0, 300);
  const retry = answer.http === 429 || (answer.http ?? 0) >= 500 || retryCodes.has(answer.error?.code ?? -1);
  if (retry) return attempts + 1 >= maxTries ? { status: "refused", note: `Gave up after ${maxTries} tries. ${words}`.slice(0, 300), countTry: true } : { status: "waiting", note: words, countTry: true };
  return { status: "refused", note: words, countTry: true };
}

/**
 * The Lookalike spec. From v27.0 Meta refuses `country` or `location_spec` here, and wants `type` or `ratio`, never
 * both (the first build sent all three and every Lookalike was refused). The country is chosen on the ad set instead.
 */
export const lookalikeSpec = () => ({ ratio: 0.01 });

/** Cuts any saved key out of text before it is logged or shown. */
export function redact(text: string, ...secrets: Array<string | null | undefined>) {
  let out = text.replace(/(access_token=)[^&\s"]+/gi, "$1[hidden]").replace(/(Bearer\s+)[A-Za-z0-9._-]{12,}/g, "$1[hidden]").replace(/EAA[A-Za-z0-9]{20,}/g, "[hidden]");
  for (const s of secrets) if (s && s.length >= 8) out = out.split(s).join("[hidden]");
  return out;
}

/* ---------------------------------------------------------------- per-advert figures */

type Action = { action_type: string; value: string };
export type InsightRow = { campaign_id?: string; campaign_name?: string; adset_id?: string; adset_name?: string; ad_id?: string; ad_name?: string; date_start?: string; spend?: string; impressions?: string; inline_link_clicks?: string; actions?: Action[]; action_values?: Action[] };

const isChat = (t: string) => t.startsWith("onsite_conversion.messaging_conversation_started") || t.startsWith("messaging_conversation_started");
const isLead = (t: string) => t === "lead" || t === "onsite_conversion.lead_grouped" || t.endsWith(".lead") || t === "offsite_conversion.fb_pixel_lead";
const isPurchase = (t: string) => t === "purchase" || t === "omni_purchase" || t.endsWith(".purchase") || t.endsWith("_purchase");

/** Meta reports one event under several names, so each figure is the largest matching value, never the sum. */
const largest = (list: Action[] | undefined, match: (t: string) => boolean) => (list ?? []).filter(a => match(a.action_type)).reduce((m, a) => Math.max(m, Number(a.value) || 0), 0);

export function advertFigures(row: InsightRow) {
  return {
    spend: Number(row.spend) || 0, impressions: Number(row.impressions) || 0, clicks: Number(row.inline_link_clicks) || 0,
    chats: largest(row.actions, isChat), leads: largest(row.actions, isLead), purchases: largest(row.actions, isPurchase), value: largest(row.action_values, isPurchase),
  };
}

/* ---------------------------------------------------------------- dates, in the ad account's own time zone */

export const periods = ["today", "yesterday", "7", "30", "month", "last_month", "custom"] as const;
export type Period = (typeof periods)[number];
/** Meta keeps figures this long. */
export const keptMonths = 37;
/** Longer stretches than this aren't compared with the one before. */
const compareDays = 92;

export const dayPlus = (day: string, days: number) => new Date(Date.parse(day + "T00:00:00Z") + days * 86_400_000).toISOString().slice(0, 10);
export function dayIn(zone: string, now = Date.now()) {
  const day = (timeZone: string) => new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  try { return day(zone); } catch { return day("Asia/Kolkata"); }
}
/** The earliest day Meta still answers for. */
export function earliestDay(today: string) {
  const [y, m] = today.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 - keptMonths + 1, 1)).toISOString().slice(0, 10);
}

/** First and last day of the period (kept inside what Meta has, never in the future), and the same length just before. */
export function periodDays(period: Period, zone: string, from?: string, to?: string, now = Date.now()) {
  const today = dayIn(zone, now), monthStart = today.slice(0, 8) + "01", first = earliestDay(today);
  let since = today, until = today;
  if (period === "yesterday") since = until = dayPlus(today, -1);
  else if (period === "7" || period === "30") since = dayPlus(today, 1 - Number(period));
  else if (period === "month") since = monthStart;
  else if (period === "last_month") { until = dayPlus(monthStart, -1); since = until.slice(0, 8) + "01"; }
  else if (period === "custom" && from && to) { since = from; until = to; }
  until = until > today ? today : until < first ? first : until;
  since = since > until ? until : since < first ? first : since;
  const length = Math.round((Date.parse(until) - Date.parse(since)) / 86_400_000) + 1, beforeSince = dayPlus(since, -length);
  return { since, until, today, before: length <= compareDays && beforeSince >= first ? { since: beforeSince, until: dayPlus(since, -1) } : null };
}

/** Days (newest first) as unbroken stretches of at most `most` days, newest first. */
export function daySpans(days: string[], most: number) {
  const spans: Array<{ since: string; until: string; length: number }> = [];
  for (const day of days) {
    const last = spans.at(-1);
    if (last && last.length < most && dayPlus(last.since, -1) === day) { last.since = day; last.length++; } else spans.push({ since: day, until: day, length: 1 });
  }
  return spans;
}
