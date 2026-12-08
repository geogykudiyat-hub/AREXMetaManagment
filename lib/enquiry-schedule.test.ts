import { test } from "node:test";
import assert from "node:assert/strict";
import { afterLastTry, buildOutcome, calendarProblem, calendarWith, dueFor, isLastTry, laterProblem, nextWorkingDate, slotFrom, slotOn, standardCalendar, startTrack, timeText, triesLeft, type OutcomeOf } from "./enquiry-schedule.ts";

// Tuesday 8 Dec 2026, India time.
const at = (s: string) => Date.parse(`${s}+05:30`);
const ist = (ms: number) => new Date(ms + 5.5 * 3600_000).toISOString().slice(0, 16).replace("T", " ");

test("a time inside a window stays in it; outside moves to the next working window", () => {
  assert.equal(ist(slotFrom(at("2026-12-08T10:30:00")).start), "2026-12-08 10:30");
  assert.equal(ist(slotFrom(at("2026-12-08T10:30:00")).end), "2026-12-08 12:00");
  assert.equal(ist(slotFrom(at("2026-12-08T19:00:00")).start), "2026-12-09 09:00");
  // Saturday evening → Monday morning (Sunday is off).
  assert.equal(ist(slotFrom(at("2026-12-12T18:30:00")).start), "2026-12-14 09:00");
});

test("new enquiry: two tries on day 0 in different windows, then day 1", () => {
  const cycle = at("2026-12-08T10:00:00");
  assert.equal(ist(dueFor("new", cycle, [])!.start), "2026-12-08 10:00");
  const first = at("2026-12-08T10:05:00");
  assert.equal(ist(dueFor("new", cycle, [first])!.start), "2026-12-08 12:00");
  assert.equal(ist(dueFor("new", cycle, [first, at("2026-12-08T12:10:00")])!.start), "2026-12-09 09:00");
  assert.equal(triesLeft("new", 0), 10);
});

test("hot lead starts 2 working days later; related 4", () => {
  const now = at("2026-12-11T11:00:00"); // Friday
  assert.equal(ist(Date.parse(startTrack("hot", now).due_at!)), "2026-12-14 09:00"); // Sat, Mon
  assert.equal(ist(Date.parse(startTrack("related", now).due_at!)), "2026-12-16 09:00");
});

test("the last unanswered try closes or moves the enquiry", () => {
  assert.deepEqual(afterLastTry({ track: "hot" }), { next: "checkin", text: "This was the last try, so it moves to Check-in (in 30 days)." });
  assert.deepEqual(afterLastTry({ track: "new" }), { close: "NOREPLY", text: "This was the last try, so the enquiry will close as Unreachable." });
  assert.equal((afterLastTry({ track: "scheduled", return_track: "related" }) as { next: string }).next, "related");
  const base: OutcomeOf = { track: "checkin", cycle_at: new Date(at("2026-09-01T09:00:00")).toISOString(), tries: [1, 2], stage: 2, replies: 1 };
  assert.ok(isLastTry(base));
  const built = buildOutcome(base, { kind: "noconnect", reason: "No answer", channel: "call", lostReason: "Went quiet" }, at("2026-12-08T10:00:00"));
  assert.equal(built.set.status, "NOREPLY");
  const hot = buildOutcome({ ...base, track: "hot", tries: [1, 2] }, { kind: "noconnect", reason: "Switched off", channel: "whatsapp" }, at("2026-12-08T10:00:00"));
  assert.equal(hot.set.track, "checkin");
  assert.equal(hot.set.status, undefined);
});

test("connected as hot lead qualifies and starts the hot track; call later pauses it", () => {
  const e: OutcomeOf = { track: "new", cycle_at: new Date(at("2026-12-08T09:00:00")).toISOString(), tries: [], stage: 1, replies: 0 };
  const now = at("2026-12-08T10:00:00");
  const hot = buildOutcome(e, { kind: "connected", label: "hot", channel: "call", note: "Wants the gold chain" }, now);
  assert.equal(hot.set.label, "hot"); assert.equal(hot.set.stage, 4); assert.equal(hot.set.track, "hot"); assert.ok(hot.set.qualified_at);
  const later = buildOutcome(e, { kind: "connected", label: "related", channel: "call", later: { date: "2026-12-20", window: 2 } }, now);
  assert.equal(later.set.track, "scheduled"); assert.equal(later.set.return_track, "related");
  assert.equal(ist(Date.parse(later.set.due_at as string)), ist(slotOn("2026-12-20", 2).start));
  const notInterested = buildOutcome(e, { kind: "notint", reason: "Price", channel: "call", later: { date: "2026-12-20", window: 0 } }, now);
  assert.equal(notInterested.set.status, "LOST"); assert.equal(notInterested.set.track, undefined);
});

test("call later on the last try keeps the enquiry open, scheduled", () => {
  const base: OutcomeOf = { track: "new", cycle_at: new Date(at("2026-09-01T09:00:00")).toISOString(), tries: [1, 2, 3, 4, 5, 6, 7, 8, 9], stage: 1, replies: 0 };
  assert.ok(isLastTry(base));
  const built = buildOutcome(base, { kind: "noconnect", reason: "No answer", channel: "call", later: { date: "2026-12-09", window: 0 } }, at("2026-12-08T16:00:00"));
  assert.equal(built.set.status, undefined);
  assert.equal(built.set.track, "scheduled");
  assert.equal(built.set.return_track, "new");
  assert.equal(ist(Date.parse(built.set.due_at as string)), "2026-12-09 09:00");
});

test("call later must be a working day, in a window not yet over", () => {
  const now = at("2026-12-08T16:00:00"); // Tuesday, 4 pm
  assert.match(laterProblem("2026-12-08", 0, now)!, /passed/);
  assert.equal(laterProblem("2026-12-08", 2, now), null);
  assert.match(laterProblem("2026-12-13", 0, now)!, /Sunday/);
  assert.match(laterProblem("2027-12-08", 0, now)!, /6 months/);
  assert.equal(nextWorkingDate(at("2026-12-12T10:00:00")), "2026-12-14"); // Saturday → Monday
  assert.equal(nextWorkingDate(now), "2026-12-09");
});

test("a center's own hours and days off are used", () => {
  // Closed on Wednesday 9 Dec; calls Monday to Friday, 10–1 and 2–5.
  const cal = { days: [1, 2, 3, 4, 5], windows: [{ name: "Late morning", from: 600, to: 780 }, { name: "Afternoon", from: 840, to: 1020 }], off: ["2026-12-09"] };
  assert.equal(ist(slotFrom(at("2026-12-08T18:00:00"), cal).start), "2026-12-10 10:00"); // Tue evening → Thu (Wed closed)
  assert.equal(ist(slotFrom(at("2026-12-11T17:30:00"), cal).start), "2026-12-14 10:00"); // Fri after hours → Mon
  assert.equal(ist(slotFrom(at("2026-12-10T13:30:00"), cal).start), "2026-12-10 14:00"); // the gap between windows
  assert.match(laterProblem("2026-12-09", 0, at("2026-12-08T10:00:00"), cal)!, /day off/);
  assert.match(laterProblem("2026-12-12", 0, at("2026-12-08T10:00:00"), cal)!, /Saturday isn't a call day/);
  assert.equal(nextWorkingDate(at("2026-12-08T10:00:00"), cal), "2026-12-10");
  // Hot lead: 2 open days after Tue → Thu (Wed off), Fri; first window of Fri.
  assert.equal(ist(Date.parse(startTrack("hot", at("2026-12-08T11:00:00"), null, cal).due_at!)), "2026-12-11 10:00");
});

test("a day off counts only at its own center", () => {
  const off = [
    { id: "1", centerId: "A", userId: null, from: "2026-12-09", to: "2026-12-09", reason: "", moved: 0 },
    { id: "2", centerId: "A", userId: 7, from: "2026-12-10", to: "2026-12-11", reason: "", moved: 0 },
  ];
  assert.deepEqual(calendarWith(undefined, off, "A", 7).off, ["2026-12-09", "2026-12-10", "2026-12-11"]);
  assert.deepEqual(calendarWith(undefined, off, "A", 8).off, ["2026-12-09"]); // someone else at A
  assert.deepEqual(calendarWith(undefined, off, "B", 7).off, []); // the same person at another center
});

test("a try made on the handler's day off is still counted in its own window", () => {
  // Away Tue 8 Dec; a colleague tries at 10 am (Morning). New track, 2nd try offset 0: the next window that day.
  const cal = { ...standardCalendar, off: ["2026-12-08"] };
  const next = dueFor("new", at("2026-12-08T09:30:00"), [at("2026-12-08T10:00:00")], cal)!;
  assert.equal(ist(next.start), "2026-12-09 09:00"); // the handler's next open time, not after Wed Morning
});

test("call hours are checked before saving", () => {
  assert.equal(calendarProblem(standardCalendar), null);
  assert.match(calendarProblem({ days: [], windows: standardCalendar.windows })!, /at least one day/);
  assert.match(calendarProblem({ days: [1], windows: [{ name: "A", from: 600, to: 700 }, { name: "B", from: 650, to: 800 }] })!, /overlaps|before/);
  assert.match(calendarProblem({ days: [1], windows: [{ name: "A", from: 600, to: 610 }] })!, /30 minutes/);
  assert.ok(calendarProblem({ days: "{1,2}" as unknown as number[], windows: standardCalendar.windows }));
  assert.equal(slotFrom(at("2026-12-08T10:00:00"), { days: "{1,2}" as unknown as number[], windows: [] }).window, 0); // falls back, no crash
  assert.equal(timeText(540), "9 am"); assert.equal(timeText(750), "12:30 pm"); assert.equal(timeText(0), "12 am");
});
