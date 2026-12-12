// A stand-in for Meta's Graph API, for local work only. It ENFORCES the rules Meta does, so a mistake shows up here
// before it reaches the real ad account (the first stand-in in the Dhruva build accepted anything, which hid a
// Lookalike bug).
//
//   npm run meta:stand-in                    listens on http://localhost:4010 (META_STAND_IN_PORT to change)
//   META_GRAPH_URL=http://localhost:4010     in .env.local; the app uses it in development only
//
// Any key works except one containing "bad" (refused, code 190). Ad account act_… and dataset ids: any digits.
// Rules it checks:
//   * events: one event per call, only the fields the app may send, Purchase or Lead, ph as 64-hex SHA-256 hashes,
//     time not in the future and not older than 7 days, value a number ≥ 0, currency 3 letters.
//   * customer audiences: subtype CUSTOM with customer_file_source USER_PROVIDED_ONLY; users payload schema
//     PHONE_SHA256 with hashes only, at most 10,000 a call. A new list is "processing" for 20 seconds.
//   * Lookalikes: refuses country or location_spec in lookalike_spec, refuses type and ratio together, wants one of
//     them, refuses a list still processing, and a list with fewer than 100 people.
// Nothing is stored on disk; restarting forgets everything.
import { createServer } from "node:http";

const port = Number(process.env.META_STAND_IN_PORT || 4010);
const version = "v27.0";
const audiences = new Map(); // id -> { name, subtype, members: Set, createdAt, origin }
const received = []; // events, for GET /_events
let nextId = 9_000_000_000;
const id = () => String(nextId++);

const hex64 = /^[0-9a-f]{64}$/;
const fail = (res, http, message, code = 100, extra = {}) => send(res, http, { error: { message, type: "OAuthException", code, error_user_msg: message, fbtrace_id: "standin", ...extra } });
function send(res, http, body) { res.writeHead(http, { "Content-Type": "application/json" }); res.end(JSON.stringify(body)); }

function checkEvent(e) {
  const allowed = new Set(["event_name", "event_id", "event_time", "action_source", "user_data", "custom_data"]);
  for (const key of Object.keys(e)) if (!allowed.has(key)) return `Field ${key} isn't one the app may send.`;
  if (!["Purchase", "Lead"].includes(e.event_name)) return "event_name must be Purchase (or Lead for a test).";
  if (typeof e.event_id !== "string" || !e.event_id) return "event_id is missing.";
  if (e.action_source !== "chat") return "action_source must be chat.";
  const now = Math.floor(Date.now() / 1000);
  if (!Number.isInteger(e.event_time) || e.event_time > now + 60) return "The event time is in the future.";
  if (e.event_time < now - 7 * 86400) return "The event is older than 7 days.";
  const u = e.user_data ?? {};
  for (const key of Object.keys(u)) if (!["ph", "country"].includes(key)) return `user_data.${key} isn't one the app may send.`;
  if (!Array.isArray(u.ph) || !u.ph.length || !u.ph.every(h => hex64.test(h))) return "user_data.ph must be SHA-256 hashes.";
  if (u.country && (!Array.isArray(u.country) || !u.country.every(h => hex64.test(h)))) return "user_data.country must be SHA-256 hashes.";
  if (e.event_name === "Purchase") {
    const c = e.custom_data ?? {};
    for (const key of Object.keys(c)) if (!["currency", "value", "content_name"].includes(key)) return `custom_data.${key} isn't one the app may send.`;
    if (!/^[A-Z]{3}$/.test(c.currency ?? "")) return "custom_data.currency must be like INR.";
    if (typeof c.value !== "number" || c.value < 0) return "custom_data.value must be a number of 0 or more.";
  }
  return null;
}

const insightCalls = []; // for GET /_insights
// Adverts: campaigns > ad sets > ads, with made-up figures for every day. Each ad: [id, name, status, spend a day,
// results a day, click rate, what it brings, sale value]. Deleted ads come back from /insights only when asked for with a filter on
// ad.effective_status, and are never listed, like Meta.
const adTree = [
  { id: "9001", name: "Winter sale", status: "ACTIVE", objective: "OUTCOME_SALES", sets: [
    { id: "9101", name: "Kochi 25-45", status: "ACTIVE", budget: "150000", ads: [["1201", "Frocks carousel", "ACTIVE", 750, 5.5, 0.02, "lead"], ["1202", "Shoes video", "ACTIVE", 580, 2.4, 0.012, "lead"]] },
    { id: "9102", name: "Thrissur 25-45", status: "ACTIVE", budget: "80000", ads: [["1204", "Festive collection reel with a long name", "ACTIVE", 660, 2.1, 0.01, "lead"], ["1205", "Old offer", "DELETED", 120, 0.2, 0.008, "lead"]] }] },
  { id: "9002", name: "Toys", status: "ACTIVE", objective: "OUTCOME_LEADS", budget: "140000", sets: [
    { id: "9103", name: "Lookalike 1%", status: "ACTIVE", ads: [["1203", "Toys reel", "ACTIVE", 900, 1.8, 0.009, "lead"], ["1206", "Toys photo", "ACTIVE", 433, 0, 0.004, "lead"]] }] },
  { id: "9003", name: "WhatsApp chats", status: "ACTIVE", objective: "OUTCOME_ENGAGEMENT", sets: [
    { id: "9104", name: "Ernakulam 20 km", status: "ACTIVE", budget: "40000", ads: [["1207", "Ask for prices", "ACTIVE", 300, 12, 0.03, "chat"], ["1208", "Store tour", "PAUSED", 90, 2, 0.011, "chat"]] }] },
  { id: "9004", name: "Onam catalogue", status: "PAUSED", objective: "OUTCOME_SALES", sets: [
    { id: "9105", name: "Past buyers", status: "CAMPAIGN_PAUSED", budget: "50000", ads: [["1209", "Catalogue", "CAMPAIGN_PAUSED", 400, 0.8, 0.015, "purchase", 1900]] }] },
  { id: "9005", name: "Never started", status: "PAUSED", objective: "OUTCOME_TRAFFIC", sets: [] },
];
const adEvents = { lead: ["lead", "onsite_conversion.lead_grouped"], chat: ["onsite_conversion.messaging_conversation_started_7d", "messaging_conversation_started_7d"], purchase: ["purchase", "omni_purchase"] };
function adRows(since, until, withDeleted) {
  const out = [];
  for (let t = Date.parse(since); t <= Math.min(Date.parse(until), Date.now()); t += 86_400_000) {
    const date = new Date(t).toISOString().slice(0, 10), n = t / 86_400_000;
    for (const c of adTree) for (const s of c.sets) for (const [ad_id, ad_name, status, spend, results, rate, kind, value] of s.ads) {
      if (status === "DELETED" && !withDeleted) continue;
      const wave = 1 + 0.2 * Math.sin(n * 1.7 + Number(ad_id)), cost = spend * wave, impressions = Math.round(cost * 6);
      const count = Math.floor(results * (n + 1)) - Math.floor(results * n);
      out.push({ campaign_id: c.id, campaign_name: c.name, adset_id: s.id, adset_name: s.name, ad_id, ad_name, date_start: date, date_stop: date, spend: cost.toFixed(2), impressions: String(impressions), inline_link_clicks: String(Math.round(impressions * rate)),
        ...(count ? { actions: adEvents[kind].map(action_type => ({ action_type, value: String(count) })) } : {}), ...(count && value ? { action_values: [{ action_type: "omni_purchase", value: String(count * value) }] } : {}) });
    }
  }
  return out;
}
const paged = (res, url, list) => {
  const after = Number(url.searchParams.get("after") ?? 0), limit = Math.min(Number(url.searchParams.get("limit") ?? 25), 500), page = list.slice(after, after + limit), more = after + page.length < list.length;
  return send(res, 200, { data: page, paging: { cursors: { after: String(after + page.length) }, ...(more ? { next: "more" } : {}) } });
};

const metaLabels = ["HIGH_VALUE_CUSTOMERS", "LOW_VALUE_CUSTOMERS", "AT_RISK", "DISENGAGED", "GENERAL_CUSTOMERS", "QUALIFIED_LEADS", "DISQUALIFIED_LEADS", "ENGAGED_USERS", "APP_USERS", "TRIAL_USERS"];
const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://localhost:${port}`);
  let raw = "";
  for await (const chunk of req) raw += chunk;
  if (url.pathname === "/_events") return send(res, 200, { received });
  if (url.pathname === "/_insights") return send(res, 200, { calls: insightCalls });
  const token = (req.headers.authorization ?? "").replace(/^Bearer /, "");
  if (url.searchParams.has("access_token")) return fail(res, 400, "Send the key in the Authorization header, never in the address.");
  if (!token) return fail(res, 400, "An access token is required.", 104);
  if (token.includes("bad")) return fail(res, 400, "Invalid OAuth access token.", 190);
  const parts = url.pathname.split("/").filter(Boolean);
  if (parts[0] !== version) return fail(res, 400, `Use Graph API ${version}.`, 2635);
  const [node, edge] = parts.slice(1);
  let body = {};
  try { body = raw ? JSON.parse(raw) : {}; } catch { return fail(res, 400, "The body isn't JSON."); }
  const method = req.method;

  if (node === "me" && !edge) return send(res, 200, { id: "robot", name: "Stand-in system user" });
  if (node === "me" && edge === "permissions") return send(res, 200, { data: ["ads_management", "ads_read", "business_management"].map(permission => ({ permission, status: "granted" })) });

  // Invoices: only a business on monthly invoicing has them (here: an ad account whose ID ends in 7).
  if (edge === "business_invoices") return node === "7007" ? send(res, 200, { data: [{ id: "i1", invoice_date: "2026-11-30", billed_amount_details: { net_amount: "100000", tax_amount: "18000" } }] }) : fail(res, 400, "Permissions error", 200);
  if (/^act_\d+$/.test(node ?? "")) {
    if (!edge && method === "GET") return send(res, 200, { id: node, name: "Stand-in ad account", currency: "INR", timezone_name: "Asia/Kolkata", business: { id: node.endsWith("7") ? "7007" : "7001", name: "Stand-in business" } });
    if (edge === "campaigns") return paged(res, url, adTree.map(c => ({ id: c.id, name: c.name, effective_status: c.status, objective: c.objective, ...(c.budget ? { daily_budget: c.budget } : {}) })));
    if (edge === "adsets") return paged(res, url, adTree.flatMap(c => c.sets.map(s => ({ id: s.id, name: s.name, effective_status: s.status, campaign_id: c.id, ...(s.budget ? { daily_budget: s.budget } : {}) }))));
    if (edge === "ads") return paged(res, url, adTree.flatMap(c => c.sets.flatMap(s => s.ads.map(([id, name, status]) => ({ id, name, effective_status: status, adset_id: s.id })))).filter(a => a.effective_status !== "DELETED"));
    if (edge === "insights") {
      const range = JSON.parse(url.searchParams.get("time_range") ?? "{}");
      if (!/^\d{4}-\d\d-\d\d$/.test(range.since ?? "") || !/^\d{4}-\d\d-\d\d$/.test(range.until ?? "") || range.since > range.until) return fail(res, 400, "time_range needs since and until.");
      const first = new Date(); first.setUTCMonth(first.getUTCMonth() - 37);
      if (Date.parse(range.since) < first.getTime()) return fail(res, 400, "The start date of the time range cannot be beyond 37 months from the current date", 3018);
      if (url.searchParams.get("level") !== "ad" || url.searchParams.get("time_increment") !== "1") return fail(res, 400, "The stand-in only answers level=ad with time_increment=1.");
      const filter = JSON.parse(url.searchParams.get("filtering") ?? "[]").find(f => f.field === "ad.effective_status");
      insightCalls.push(range);
      return paged(res, url, adRows(range.since, range.until, filter?.value.includes("DELETED")));
    }
    if (edge === "customaudiences" && method === "POST") {
      if (body.subtype === "CUSTOM") {
        if (body.customer_file_source !== "USER_PROVIDED_ONLY") return fail(res, 400, "customer_file_source must be USER_PROVIDED_ONLY.", 2654);
        if (!body.name) return fail(res, 400, "A name is required.", 2654);
        // audience_labels (added April 2026): a list of Meta's label values.
        const labels = typeof body.audience_labels === "string" ? JSON.parse(body.audience_labels) : body.audience_labels;
        if (labels !== undefined && (!Array.isArray(labels) || !labels.every(l => metaLabels.includes(l)))) return fail(res, 400, `audience_labels must be a list of ${metaLabels.join(", ")}.`, 100);
        const newId = id();
        audiences.set(newId, { name: body.name, subtype: "CUSTOM", labels: labels ?? [], members: new Set(), createdAt: Date.now() });
        return send(res, 200, { id: newId });
      }
      if (body.subtype === "LOOKALIKE") {
        let spec;
        try { spec = typeof body.lookalike_spec === "string" ? JSON.parse(body.lookalike_spec) : body.lookalike_spec; } catch { return fail(res, 400, "lookalike_spec isn't JSON."); }
        if (!spec) return fail(res, 400, "lookalike_spec is required.", 2654);
        if ("country" in spec || "location_spec" in spec) return fail(res, 400, "Lookalike spec can't contain country or location_spec in this version. Choose the location on the ad set.", 2654);
        if ("type" in spec && "ratio" in spec) return fail(res, 400, "Give type or ratio in lookalike_spec, not both.", 2654);
        if (!("type" in spec) && !("ratio" in spec)) return fail(res, 400, "lookalike_spec needs type or ratio.", 2654);
        const origin = audiences.get(String(body.origin_audience_id));
        if (!origin) return fail(res, 400, "The source audience doesn't exist.", 100);
        if (Date.now() - origin.createdAt < 20_000) return fail(res, 400, "The source audience is still being processed. Try again later.", 2654);
        if (origin.members.size < 100) return fail(res, 400, "The source audience needs at least 100 people.", 2654);
        const newId = id();
        audiences.set(newId, { name: body.name, subtype: "LOOKALIKE", members: new Set(), createdAt: Date.now(), origin: body.origin_audience_id });
        return send(res, 200, { id: newId });
      }
      return fail(res, 400, "subtype must be CUSTOM or LOOKALIKE.", 2654);
    }
  }

  const audience = audiences.get(node ?? "");
  if (audience) {
    if (!edge && method === "DELETE") { audiences.delete(node); return send(res, 200, { success: true }); }
    if (!edge && method === "GET") {
      const processing = Date.now() - audience.createdAt < 20_000;
      return send(res, 200, { id: node, name: audience.name, audience_labels: audience.labels ?? [], operation_status: { code: processing ? 300 : 200, description: processing ? "Processing" : "Normal" }, approximate_count: audience.members.size });
    }
    if (edge === "users" && (method === "POST" || method === "DELETE")) {
      const p = body.payload ?? {};
      if (p.schema !== "PHONE_SHA256") return fail(res, 400, "payload.schema must be PHONE_SHA256.", 2650);
      if (!Array.isArray(p.data) || p.data.length > 10_000) return fail(res, 400, "payload.data must be a list of at most 10,000.", 2650);
      if (!p.data.every(h => typeof h === "string" && hex64.test(h))) return fail(res, 400, "payload.data must be SHA-256 hashes only.", 2650);
      for (const h of p.data) { if (method === "POST") audience.members.add(h); else audience.members.delete(h); }
      return send(res, 200, { audience_id: node, num_received: p.data.length, num_invalid_entries: 0 });
    }
  }

  if (/^\d+$/.test(node ?? "")) {
    // A dataset.
    if (!edge && method === "GET") return send(res, 200, { id: node, owner_business: { id: "biz1", name: "Stand-in business" } });
    if (edge === "assigned_users") return send(res, 200, { data: [{ id: "robot", tasks: ["MANAGE", "UPLOAD"] }] });
    if (edge === "events" && method === "POST") {
      if (!Array.isArray(body.data) || body.data.length !== 1) return fail(res, 400, "Send one event per call.");
      const problem = checkEvent(body.data[0]);
      if (problem) return fail(res, 400, problem, 100);
      received.push({ ...body.data[0], test_event_code: body.test_event_code ?? null, at: new Date().toISOString() });
      return send(res, 200, { events_received: 1, messages: [], fbtrace_id: "standin" });
    }
  }
  return fail(res, 404, `Unknown path ${url.pathname} for ${method}.`, 803);
});

server.listen(port, () => console.log(`Stand-in Meta on http://localhost:${port} (Graph ${version}). Set META_GRAPH_URL=http://localhost:${port} in .env.local.`));
