// Starts the stand-in Meta (scripts/meta-stand-in.mjs) and checks it enforces Meta's rules, and that what the app
// builds (lib/meta-rules.ts) passes them.   npm run test:meta
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { lookalikeSpec, phoneHash, countryHash, purchaseEvent, testEvent } from "./meta-rules.ts";

const port = 4500 + Math.floor(Math.random() * 400);
const base = `http://localhost:${port}/v27.0`;
let server: ChildProcess;
const call = async (method: string, path: string, body?: unknown, token = "standin-key") => {
  const r = await fetch(`${base}/${path}`, { method, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- a test reading Meta-shaped answers
  return { status: r.status, body: await r.json() as Record<string, any> };
};

before(async () => {
  server = spawn(process.execPath, ["scripts/meta-stand-in.mjs"], { env: { ...process.env, META_STAND_IN_PORT: String(port) }, stdio: "pipe" });
  await new Promise<void>(resolve => server.stdout!.once("data", () => resolve()));
});
after(() => { server.kill(); });

test("the app's Purchase event is accepted; extra fields and future times are refused", async () => {
  const event = purchaseEvent({ id: "r1", stage: "first_order", value_minor: 99900, currency: "INR", occurred_at: new Date().toISOString(), phone_hash: phoneHash("9876543210")!, country_hash: countryHash("9876543210") });
  assert.equal((await call("POST", "123456789/events", { data: [event] })).status, 200);
  assert.equal((await call("POST", "123456789/events", { data: [testEvent()], test_event_code: "TEST1" })).status, 200);
  const withName = { ...event, user_data: { ...event.user_data, fn: ["x"] } };
  assert.match((await call("POST", "123456789/events", { data: [withName] })).body.error.message, /user_data.fn/);
  const future = { ...event, event_time: Math.floor(Date.now() / 1000) + 3600 };
  assert.match((await call("POST", "123456789/events", { data: [future] })).body.error.message, /future/);
  assert.equal((await call("POST", "123456789/events", { data: [event, event] })).status, 400);
});

test("bad keys and keys in the address are refused", async () => {
  assert.equal((await call("GET", "me", undefined, "a-bad-key")).body.error.code, 190);
  const r = await fetch(`${base}/me?access_token=x`, { headers: { Authorization: "Bearer k" } });
  assert.equal(r.status, 400);
});

test("Lookalike rules: spec, processing list, 100 people", async () => {
  const made = await call("POST", "act_123456/customaudiences", { name: "Kochi customers", subtype: "CUSTOM", customer_file_source: "USER_PROVIDED_ONLY" });
  const audience = made.body.id as string;
  const hashes = Array.from({ length: 120 }, (_, i) => phoneHash(String(9000000000 + i))!);
  assert.equal((await call("POST", `${audience}/users`, { payload: { schema: "PHONE", data: hashes } })).status, 400);
  assert.equal((await call("POST", `${audience}/users`, { payload: { schema: "PHONE_SHA256", data: hashes } })).body.num_received, 120);
  const look = (spec: unknown) => call("POST", "act_123456/customaudiences", { name: "L", subtype: "LOOKALIKE", origin_audience_id: audience, lookalike_spec: JSON.stringify(spec) });
  assert.match((await look({ ratio: 0.01, country: "IN" })).body.error.message, /country/);
  assert.match((await look({ ratio: 0.01, type: "similarity" })).body.error.message, /not both/);
  assert.match((await look(lookalikeSpec())).body.error.message, /still being processed/);
  assert.equal((await call("GET", audience)).body.operation_status.description, "Processing");
});
