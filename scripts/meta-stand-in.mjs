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

const insights = [
  { campaign_name: "Winter sale", adset_name: "Kochi 25-45", ad_name: "Frocks carousel", ad_id: "1201", spend: "4520.50",
    actions: [{ action_type: "onsite_conversion.messaging_conversation_started_7d", value: "64" }, { action_type: "messaging_conversation_started_7d", value: "60" }, { action_type: "lead", value: "12" }, { action_type: "purchase", value: "5" }, { action_type: "omni_purchase", value: "6" }],
    action_values: [{ action_type: "omni_purchase", value: "18400" }, { action_type: "purchase", value: "15200" }] },
  { campaign_name: "Winter sale", adset_name: "Kochi 25-45", ad_name: "Shoes video", ad_id: "1202", spend: "2100",
    actions: [{ action_type: "onsite_conversion.messaging_conversation_started_7d", value: "30" }, { action_type: "lead", value: "4" }] },
  { campaign_name: "Toys", adset_name: "Lookalike 1%", ad_name: "Toys reel", ad_id: "1203", spend: "980",
    actions: [{ action_type: "offsite_conversion.fb_pixel_purchase", value: "2" }], action_values: [{ action_type: "offsite_conversion.fb_pixel_purchase", value: "3600" }] },
];

const metaLabels = ["HIGH_VALUE_CUSTOMERS", "LOW_VALUE_CUSTOMERS", "AT_RISK", "DISENGAGED", "GENERAL_CUSTOMERS", "QUALIFIED_LEADS", "DISQUALIFIED_LEADS", "ENGAGED_USERS", "APP_USERS", "TRIAL_USERS"];
const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://localhost:${port}`);
  let raw = "";
  for await (const chunk of req) raw += chunk;
  if (url.pathname === "/_events") return send(res, 200, { received });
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

  if (/^act_\d+$/.test(node ?? "")) {
    if (!edge && method === "GET") return send(res, 200, { id: node, name: "Stand-in ad account", business: { id: "biz1", name: "Stand-in business" } });
    if (edge === "insights") {
      const range = JSON.parse(url.searchParams.get("time_range") ?? "{}");
      if (!range.since || !range.until) return fail(res, 400, "time_range needs since and until.");
      const after = Number(url.searchParams.get("after") ?? 0), limit = Number(url.searchParams.get("limit") ?? 100);
      const page = insights.slice(after, after + Math.min(limit, 2)); // 2 a page, so paging gets used
      const more = after + page.length < insights.length;
      return send(res, 200, { data: page, paging: { cursors: { after: String(after + page.length) }, ...(more ? { next: "more" } : {}) } });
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
