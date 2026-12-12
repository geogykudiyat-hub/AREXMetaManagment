// node --experimental-strip-types --test lib/meta-rules.test.ts   (npm run test:meta)
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { advertFigures, daySpans, periodDays, countryHash, lookalikeSpec, metaPhone, outcomeOf, phoneHash, purchaseEvent, redact } from "./meta-rules.ts";

const sha = (t: string) => createHash("sha256").update(t).digest("hex");

test("phones: India gets 91, abroad loses +, anything else is not sent", () => {
  assert.equal(metaPhone("9876543210"), "919876543210");
  assert.equal(metaPhone("+447700900123"), "447700900123");
  assert.equal(metaPhone("98765"), null);
  assert.equal(metaPhone("removed:abc"), null);
  assert.equal(phoneHash("9876543210"), sha("919876543210"));
  assert.equal(countryHash("9876543210"), sha("in"));
  assert.equal(countryHash("+447700900123"), null);
});

test("the Purchase event carries only the scrambled phone, country, time and amount", () => {
  const now = Date.parse("2026-12-07T10:00:00Z");
  const event = purchaseEvent({ id: "r1", stage: "first_order", value_minor: 249900, currency: "INR", occurred_at: "2026-12-07T12:00:00Z", phone_hash: "h", country_hash: "c" }, now);
  assert.deepEqual(event, {
    event_name: "Purchase", event_id: "r1", event_time: now / 1000, action_source: "chat",
    user_data: { ph: ["h"], country: ["c"] }, custom_data: { currency: "INR", value: 2499, content_name: "First order" },
  });
  const repeat = purchaseEvent({ id: "r2", stage: "repeat_order", value_minor: -5, currency: "INR", occurred_at: "2026-12-06T00:00:00Z", phone_hash: "h", country_hash: null }, now);
  assert.equal(repeat.custom_data.value, 0);
  assert.equal(repeat.custom_data.content_name, "Repeat order");
  assert.deepEqual(repeat.user_data, { ph: ["h"] });
});

test("Meta's answers", () => {
  assert.equal(outcomeOf({ http: 200 }, 0).status, "sent");
  assert.equal(outcomeOf({ http: 429, error: { message: "slow down" } }, 0).status, "waiting");
  assert.equal(outcomeOf({ http: 400, error: { code: 17, message: "limit" } }, 1).status, "waiting");
  assert.match(outcomeOf({ http: 503, error: {} }, 4).note ?? "", /Gave up after 5 tries/);
  assert.equal(outcomeOf({ http: 503, error: {} }, 4).status, "refused");
  assert.deepEqual(outcomeOf({ network: "not_opened" }, 0), { status: "waiting", countTry: false });
  assert.equal(outcomeOf({ network: "dropped" }, 0).status, "unconfirmed");
  const refused = outcomeOf({ http: 400, error: { code: 100, message: "bad", error_user_msg: "The dataset can't receive events" } }, 0);
  assert.deepEqual([refused.status, refused.note], ["refused", "The dataset can't receive events"]);
});

test("Lookalike spec has a ratio only (no country, location_spec or type)", () => {
  assert.deepEqual(lookalikeSpec(), { ratio: 0.01 });
});

test("advert figures take the largest matching value, never the sum", () => {
  const f = advertFigures({ ad_id: "1", spend: "1000", actions: [
    { action_type: "onsite_conversion.messaging_conversation_started_7d", value: "20" }, { action_type: "messaging_conversation_started_7d", value: "18" },
    { action_type: "purchase", value: "4" }, { action_type: "omni_purchase", value: "5" }, { action_type: "offsite_conversion.fb_pixel_purchase", value: "3" },
    { action_type: "lead", value: "10" },
  ], action_values: [{ action_type: "purchase", value: "9000" }, { action_type: "omni_purchase", value: "9500" }] });
  assert.deepEqual([f.spend, f.chats, f.purchases, f.leads, f.value], [1000, 20, 5, 10, 9500]);
});

test("secrets are cut out of text", () => {
  assert.equal(redact("x access_token=EAAB123456789012345678901234 y", ""), "x access_token=[hidden] y");
  assert.equal(redact("key mysecretkey123 here", "mysecretkey123"), "key [hidden] here");
});

test("periods follow the ad account's own day, stay inside what Meta keeps, and compare with the stretch before", () => {
  const now = Date.parse("2026-12-11T20:00:00Z"); // already the 12th in India
  assert.deepEqual(periodDays("today", "Asia/Kolkata", undefined, undefined, now).since, "2026-12-12");
  assert.equal(periodDays("today", "America/New_York", undefined, undefined, now).since, "2026-12-11");
  const week = periodDays("7", "Asia/Kolkata", undefined, undefined, now);
  assert.deepEqual([week.since, week.until, week.before], ["2026-12-06", "2026-12-12", { since: "2026-11-29", until: "2026-12-05" }]);
  const last = periodDays("last_month", "Asia/Kolkata", undefined, undefined, now);
  assert.deepEqual([last.since, last.until], ["2026-11-01", "2026-11-30"]);
  const wide = periodDays("custom", "Asia/Kolkata", "2010-01-01", "2030-01-01", now);
  assert.deepEqual([wide.since, wide.until, wide.before], ["2023-12-01", "2026-12-12", null]);
});

test("days to read are grouped into unbroken stretches", () => {
  assert.deepEqual(daySpans(["2026-12-03", "2026-12-02", "2026-12-01", "2026-11-28"], 2).map(s => [s.since, s.until]), [["2026-12-02", "2026-12-03"], ["2026-12-01", "2026-12-01"], ["2026-11-28", "2026-11-28"]]);
});
