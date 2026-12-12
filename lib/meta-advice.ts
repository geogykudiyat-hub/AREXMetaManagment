/**
 * By Advert's own judgement, from the numbers only (Meta's recommendations are never asked for): which campaign and ad
 * do best, and what to change. No database, network or secrets, so it runs in the browser (switching Active / All makes
 * no request) and is tested directly (lib/meta-advice.test.ts). Rules: docs/plan-by-advert.md, sections 3 and 4.
 */

/** [spend, impressions, clicks, chats, leads, purchases, purchase value] */
export type Figures = [number, number, number, number, number, number, number];
export type Goal = "purchases" | "leads" | "chats" | "clicks";
export type AdRow = { id: string; name: string; status: string; now: Figures; before: Figures | null };
export type SetRow = { id: string; name: string; status: string; budget: boolean; ads: AdRow[] };
export type CampaignRow = { id: string; name: string; status: string; objective: string | null; goal: Goal | null; budget: boolean; sets: SetRow[] };

export type AdviceKind = "stop" | "refresh" | "cut" | "replies" | "raise" | "copy" | "keep" | "wait";
export type Advice = { kind: AdviceKind; why: string };
export type Level = "campaign" | "adset" | "ad";
export type Node = {
  id: string; level: Level; name: string; active: boolean; state: string; goal: Goal; budget: boolean;
  now: Figures; before: Figures | null; results: number; cost: number | null; roas: number | null;
  /** Cost per result compared with the period before: 0.2 is 20% dearer. */
  change: number | null;
  advice: Advice | null; best: boolean; children: Node[];
};
export type Best = { goal: Goal; campaign: Node | null; adInside: Node | null; ad: { node: Node; campaign: string } | null; compared: number };
export type Change = { node: Node; path: string; advice: Advice };

/** Fewer results than this is luck, not performance. */
export const enough = 10;
const at: Record<Goal, number> = { clicks: 2, chats: 3, leads: 4, purchases: 5 };
export const goalWord: Record<Goal, [one: string, many: string]> = { purchases: ["purchase", "purchases"], leads: ["lead", "leads"], chats: ["chat", "chats"], clicks: ["click", "clicks"] };

export const addUp = (list: Array<Figures | null>): Figures => list.reduce<Figures>((t, f) => f ? t.map((n, i) => n + f[i]) as Figures : t, [0, 0, 0, 0, 0, 0, 0]);

/** Spend without tax, the tax, and both together. */
export function withTax(spend: number, percent: number, included: boolean) {
  const round = (n: number) => Math.round(n * 100) / 100;
  if (included) { const net = round(spend / (1 + percent / 100)); return { net, tax: round(spend - net), total: round(spend) }; }
  const tax = round(spend * percent / 100);
  return { net: round(spend), tax, total: round(spend + tax) };
}

/** What a campaign is for. If it got none of that but did get something else, it is judged on what it got. */
export function goalOf(objective: string | null, now: Figures): Goal {
  const o = objective ?? "";
  const aim: Goal = /SALES|CONVERSIONS/.test(o) ? "purchases" : /LEAD/.test(o) ? "leads" : /ENGAGEMENT|MESSAGES/.test(o) ? "chats" : "clicks";
  if (now[at[aim]] > 0) return aim;
  return (["purchases", "leads", "chats", "clicks"] as Goal[]).find(g => now[at[g]] > 0) ?? aim;
}

const stateWord = (status: string) => ({
  ACTIVE: "Active", PAUSED: "Paused", CAMPAIGN_PAUSED: "Campaign paused", ADSET_PAUSED: "Ad set paused", IN_PROCESS: "Being processed", WITH_ISSUES: "Has a problem in Meta",
  PENDING_REVIEW: "In review", DISAPPROVED: "Rejected by Meta", PENDING_BILLING_INFO: "Waiting for billing",
} as Record<string, string>)[status] ?? "Ended";

type Base = { spend: number; results: number; value: number; chatSpend: number; chats: number; leads: number };
const each = (spend: number, n: number) => n > 0 ? spend / n : null;

function node(level: Level, row: { id: string; name: string; status: string }, goal: Goal, budget: boolean, active: boolean, now: Figures, before: Figures | null, children: Node[]): Node {
  const results = now[at[goal]], cost = each(now[0], results), was = before ? each(before[0], before[at[goal]]) : null;
  return {
    id: row.id, level, name: row.name, active, state: active || row.status !== "ACTIVE" ? stateWord(row.status) : "Nothing running", goal, budget, now, before, results, cost,
    roas: goal === "purchases" && now[6] > 0 && now[0] > 0 ? now[6] / now[0] : null,
    change: cost !== null && was ? cost / was - 1 : null, advice: null, best: false, children,
  };
}

/** Judged by money back: Meta has sale values, and this one's sales aren't merely missing theirs. */
const valued = (n: Node, base: Base) => n.goal === "purchases" && base.value > 0 && (n.now[6] > 0 || n.results === 0);

/** How well a node does against the average: 1 is average, 2 is twice as good. Purchases count by value when Meta has it. */
function against(n: Node, base: Base) {
  if (n.now[0] <= 0 || base.spend <= 0) return null;
  const byValue = valued(n, base);
  const average = (byValue ? base.value : base.results) / base.spend;
  return average > 0 ? (byValue ? n.now[6] : n.results) / n.now[0] / average : null;
}

const percent = (n: number) => `${Math.round(Math.abs(n) * 100)}%`;

export function advise(n: Node, base: Base, money: (n: number) => string): Advice {
  const [one, many] = goalWord[n.goal], counted = `${n.results} ${n.results === 1 ? one : many}`;
  const average = each(base.spend, base.results), score = against(n, base);
  if (n.now[0] <= 0) return { kind: "wait", why: "Spent nothing in these dates." };
  if (average === null || score === null) return { kind: "wait", why: `No ${many} in these dates to compare with.` };
  const expected = n.now[0] / average;
  if (n.results === 0) return expected >= 3 ? { kind: "stop", why: `${money(n.now[0])} spent and no ${one}. The average ${one} costs ${money(average)}.` }
    : { kind: "wait", why: `Too early: ${money(n.now[0])} spent, and the average ${one} costs ${money(average)}.` };
  // Ten results, or money that should have brought ten, is enough to judge.
  if (Math.max(n.results, expected) < enough) return { kind: "wait", why: `Too early: only ${counted} so far.` };
  const byValue = valued(n, base);
  const compared = byValue ? `${(n.roas ?? 0).toFixed(1)} back for each 1 spent, average ${(base.value / base.spend).toFixed(1)}, over ${counted}` : `${money(n.cost!)} a ${one}, average ${money(average)}, over ${counted}`;
  const b = n.before, clickRate = n.now[1] ? n.now[2] / n.now[1] : 0, clickRateBefore = b?.[1] ? b[2] / b[1] : 0;
  if (b && n.now[1] >= 1000 && b[1] >= 1000 && b[at[n.goal]] >= enough && clickRate <= clickRateBefore * 0.75 && (n.change ?? 0) >= 0.25)
    return { kind: "refresh", why: `People click ${percent(1 - clickRate / clickRateBefore)} less than in the period before and each ${one} costs ${percent(n.change!)} more. Try a new picture or text.` };
  if (score <= 1 / 1.5) return { kind: "cut", why: compared + (n.level === "ad" ? ". Pause it or replace it." : n.budget ? ". Lower its budget." : ". Its budget is set elsewhere, so fix or pause it.") };
  const chatAverage = each(base.chatSpend, base.chats), chatCost = each(n.now[0], n.now[3]);
  if (n.now[3] >= 20 && base.leads >= enough && chatAverage !== null && chatCost !== null && chatCost < chatAverage && n.now[4] / n.now[3] < base.leads / base.chats / 2)
    return { kind: "replies", why: `Chats are cheap at ${money(chatCost)}, but only ${n.now[4]} of ${n.now[3]} became leads. Check how they are answered.` };
  if (score >= 1 / 0.75 && n.results >= enough && (n.change ?? 0) <= 0.1) {
    if (n.level === "ad") return { kind: "copy", why: `${compared}. Make more like it.` };
    if (n.budget) return { kind: "raise", why: `${compared}. Raise its budget by about 20%.` };
  }
  return { kind: "keep", why: compared };
}

/** The whole tree with advice, the best ones, and what to change. `onlyActive` narrows the campaigns, never the averages. */
export function judge(rows: CampaignRow[], onlyActive: boolean, money: (n: number) => string) {
  const campaigns = rows.map(c => {
    const all = c.sets.flatMap(s => s.ads), total = addUp(all.map(a => a.now)), goal = c.goal ?? goalOf(c.objective, total);
    const before = (ads: AdRow[]) => ads.some(a => a.before) ? addUp(ads.map(a => a.before)) : null;
    const sets = c.sets.map(s => {
      const ads = s.ads.map(a => node("ad", a, goal, false, a.status === "ACTIVE" && s.status === "ACTIVE" && c.status === "ACTIVE", a.now, a.before, []));
      return node("adset", s, goal, s.budget, ads.some(a => a.active), addUp(ads.map(a => a.now)), before(s.ads), bySpend(ads));
    });
    return node("campaign", c, goal, c.budget, sets.some(s => s.active), total, before(all), bySpend(sets));
  });

  const bases = new Map<Goal, Base>();
  for (const c of campaigns) {
    const b = bases.get(c.goal) ?? { spend: 0, results: 0, value: 0, chatSpend: 0, chats: 0, leads: 0 };
    b.spend += c.now[0]; b.results += c.results; b.value += c.now[6];
    if (c.now[3]) { b.chatSpend += c.now[0]; b.chats += c.now[3]; b.leads += c.now[4]; }
    bases.set(c.goal, b);
  }
  const walk = (list: Node[], base: Base) => { for (const n of list) { if (n.active) n.advice = advise(n, base, money); walk(n.children, base); } };
  for (const c of campaigns) walk([c], bases.get(c.goal)!);

  const shown = bySpend(onlyActive ? campaigns.filter(c => c.active) : campaigns);
  const adsOf = (c: Node) => c.children.flatMap(s => s.children);
  const top = (list: Node[], base: Base) => {
    // Looking at what is running now, an advert that has ended isn't named the best.
    const spent = list.filter(n => n.now[0] > 0 && (!onlyActive || n.active));
    if (spent.length < 2) return null; // nothing to be better than
    return spent.filter(n => n.results >= enough).sort((a, b) => (against(b, base) ?? 0) - (against(a, base) ?? 0))[0] ?? null;
  };
  const goals = [...new Set(shown.filter(c => c.now[0] > 0).map(c => c.goal))];
  const best: Best[] = goals.map(goal => {
    const base = bases.get(goal)!, list = shown.filter(c => c.goal === goal && c.now[0] > 0);
    for (const c of list) { const a = top(adsOf(c), base); if (a) a.best = true; }
    const campaign = top(list, base);
    if (campaign) campaign.best = true;
    const ad = top(list.flatMap(adsOf), base);
    return { goal, campaign, adInside: campaign ? adsOf(campaign).find(a => a.best) ?? null : null, ad: ad ? { node: ad, campaign: list.find(c => adsOf(c).includes(ad))!.name } : null, compared: list.length };
  });

  const order: AdviceKind[] = ["stop", "cut", "refresh", "replies", "raise", "copy"];
  const changes: Change[] = [];
  const collect = (n: Node, path: string[], above: AdviceKind[]) => {
    const kind = n.advice?.kind;
    // A part says nothing new when the whole it belongs to already has the same advice and is stopped or has no other part.
    const said = kind && above.includes(kind);
    if (n.advice && kind && order.includes(kind) && !said) changes.push({ node: n, path: path.join(" › "), advice: n.advice });
    const parts = n.children.filter(x => x.now[0] > 0 && x.active);
    const pass = kind === "stop" ? ["stop" as const] : parts.length === 1 ? [...above, ...(kind ? [kind, ...(kind === "raise" ? ["copy" as const] : [])] : [])] : above.filter(k => k === "stop");
    for (const x of parts) collect(x, [...path, n.name], pass);
  };
  for (const c of shown) collect(c, [], []);
  changes.sort((a, b) => order.indexOf(a.advice.kind) - order.indexOf(b.advice.kind) || b.node.now[0] - a.node.now[0]);

  // Budget can move between two places that each hold one and are judged on the same result.
  const raise = changes.find(c => c.advice.kind === "raise");
  const from = raise && changes.find(c => (c.advice.kind === "cut" || c.advice.kind === "stop") && c.node.budget && c.node.goal === raise.node.goal && c.node.id !== raise.node.id);
  return { campaigns: shown, total: addUp(shown.map(c => c.now)), best, changes, move: raise && from ? { from: from.node.name, to: raise.node.name } : null, activeCount: campaigns.filter(c => c.active).length, allCount: campaigns.length };
}
const bySpend = (list: Node[]) => [...list].sort((a, b) => b.now[0] - a.now[0]);
