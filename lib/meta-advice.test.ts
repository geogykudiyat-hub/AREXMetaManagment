// By Advert's best and advice rules.   npm run test:meta
import { test } from "node:test";
import assert from "node:assert/strict";
import { goalOf, judge, withTax, type AdRow, type CampaignRow, type Figures } from "./meta-advice.ts";

const money = (n: number) => `₹${Math.round(n)}`;
const f = (spend: number, leads = 0, more: Partial<{ impressions: number; clicks: number; chats: number; purchases: number; value: number }> = {}): Figures =>
  [spend, more.impressions ?? 0, more.clicks ?? 0, more.chats ?? 0, leads, more.purchases ?? 0, more.value ?? 0];
const ad = (id: string, now: Figures, before: Figures | null = null, status = "ACTIVE"): AdRow => ({ id, name: id, status, now, before });
const campaign = (id: string, ads: AdRow[], more: Partial<CampaignRow> = {}): CampaignRow =>
  ({ id, name: id, status: "ACTIVE", objective: "OUTCOME_LEADS", goal: null, budget: true, sets: [{ id: `${id}-set`, name: `${id}-set`, status: "ACTIVE", budget: false, ads }], ...more });
const kindOf = (r: ReturnType<typeof judge>, id: string) => {
  for (const c of r.campaigns) for (const n of [c, ...c.children, ...c.children.flatMap(s => s.children)]) if (n.id === id) return n.advice?.kind ?? null;
  return undefined;
};

test("tax is added to the spend, or taken out when Meta's spend includes it", () => {
  assert.deepEqual(withTax(40000, 18, false), { net: 40000, tax: 7200, total: 47200 });
  assert.deepEqual(withTax(47200, 18, true), { net: 40000, tax: 7200, total: 47200 });
  assert.deepEqual(withTax(100, 0, false), { net: 100, tax: 0, total: 100 });
});

test("a campaign is judged on its objective, or on what it did get", () => {
  assert.equal(goalOf("OUTCOME_LEADS", f(10, 3)), "leads");
  assert.equal(goalOf("OUTCOME_SALES", f(10, 0, { chats: 60 })), "chats");
  assert.equal(goalOf("OUTCOME_SALES", f(10)), "purchases");
  assert.equal(goalOf("OUTCOME_TRAFFIC", f(10, 0, { clicks: 5 })), "clicks");
});

test("the plan's example: best campaign, the best ad in it, cut back and raise", () => {
  const r = judge([campaign("Winter", [ad("frocks", f(9000, 66)), ad("shoes", f(15000, 54))]), campaign("Toys", [ad("reel", f(16000, 32))])], true, money);
  assert.equal(r.total[0], 40000);
  assert.equal(r.best[0].campaign?.id, "Winter");
  assert.equal(r.best[0].adInside?.id, "frocks");
  assert.equal(r.best[0].ad?.node.id, "frocks");
  assert.equal(kindOf(r, "Toys"), "cut");
  assert.equal(kindOf(r, "frocks"), "copy");
  // Toys has one ad set and one ad: its advice is said once.
  assert.deepEqual(r.changes.filter(c => c.advice.kind === "cut").map(c => c.node.id), ["Toys"]);
});

test("one lucky sale never wins, and a lone campaign is not called best", () => {
  const lucky = judge([campaign("Lucky", [ad("a", f(10, 1))]), campaign("Steady", [ad("b", f(2000, 20))])], true, money);
  assert.equal(lucky.best[0].campaign?.id, "Steady");
  assert.equal(kindOf(lucky, "Lucky"), "wait");
  assert.equal(judge([campaign("Only", [ad("a", f(2000, 20))])], true, money).best[0].campaign, null);
});

test("money with no result stops; a little money waits", () => {
  const rows = [campaign("Good", [ad("g", f(2000, 20))]), campaign("None", [ad("n", f(400))]), campaign("New", [ad("w", f(150))])];
  const r = judge(rows, true, money);
  assert.equal(kindOf(r, "None"), "stop");
  assert.equal(kindOf(r, "New"), "wait");
  assert.deepEqual(r.changes.filter(c => c.advice.kind === "stop").map(c => c.node.id), ["None"]);
});

test("spend that should have brought ten results is judged even with fewer", () => {
  assert.equal(kindOf(judge([campaign("Good", [ad("g", f(5000, 100))]), campaign("Poor", [ad("p", f(3000, 4))])], true, money), "Poor"), "cut");
});

test("a tired ad is refreshed before it is cut", () => {
  const tired = ad("t", f(3000, 20, { impressions: 50000, clicks: 250 }), f(2000, 25, { impressions: 40000, clicks: 400 }));
  assert.equal(kindOf(judge([campaign("A", [tired]), campaign("B", [ad("b", f(3000, 40))])], true, money), "t"), "refresh");
});

test("raise only where a budget is set and it is not getting dearer", () => {
  const good = (before: Figures | null, budget = true) => kindOf(judge([campaign("Good", [ad("g", f(2000, 40), before)], { budget }), campaign("Rest", [ad("r", f(6000, 40))])], true, money), "Good");
  assert.equal(good(null), "raise");
  assert.equal(good(null, false), "keep");
  assert.equal(good(f(2000, 60)), "keep");
});

test("budget moves only between places judged on the same result", () => {
  const rows = [campaign("Good", [ad("g", f(2000, 40))]), campaign("Bad", [ad("b", f(6000, 20))])];
  assert.deepEqual(judge(rows, true, money).move, { from: "Bad", to: "Good" });
});

test("purchases are compared by the money they bring back", () => {
  const sale = (id: string, spend: number, purchases: number, value: number) => campaign(id, [ad(`${id}-ad`, f(spend, 0, { purchases, value }))], { objective: "OUTCOME_SALES" });
  const r = judge([sale("Many small", 1000, 20, 2000), sale("Few big", 1000, 10, 9000)], true, money);
  assert.equal(r.best[0].campaign?.id, "Few big");
});

test("active only narrows the campaigns, not the averages; paused ones get no advice", () => {
  const rows = [campaign("On", [ad("a", f(2000, 20))]), campaign("Off", [ad("b", f(9000, 20))], { status: "PAUSED" }), campaign("Idle", [ad("c", f(0), null, "PAUSED")])];
  const active = judge(rows, true, money), all = judge(rows, false, money);
  assert.deepEqual(active.campaigns.map(c => c.id), ["On"]);
  assert.equal(active.total[0], 2000);
  assert.equal(all.campaigns.length, 3);
  assert.equal(kindOf(all, "Off"), null);
  assert.equal(kindOf(active, "On"), kindOf(all, "On"));
});

test("an advert that has ended isn't the best one while looking at active campaigns", () => {
  const rows = [campaign("A", [ad("ended", f(1000, 50), null, "PAUSED"), ad("x", f(2000, 30)), ad("y", f(2000, 20))]), campaign("B", [ad("b", f(2000, 12))])];
  assert.equal(judge(rows, true, money).best[0].ad?.node.id, "x");
  assert.equal(judge(rows, false, money).best[0].ad?.node.id, "ended");
});

test("sales without a value are judged by how many there were, not as worth nothing", () => {
  const sales = { objective: "OUTCOME_SALES" };
  const r = judge([campaign("Valued", [ad("v", f(2000, 0, { purchases: 20, value: 8000 }))], sales), campaign("Bare", [ad("n", f(2000, 0, { purchases: 20 }))], sales)], true, money);
  assert.equal(kindOf(r, "Bare"), "keep");
});
