/**
 * The follow-up rules for enquiries: call windows, the try schedule of each track and what saving a call outcome
 * changes. Pure (no database, network or screen), so lib/enquiry-schedule.test.ts tests it directly; the call outcome
 * window (components/enquiries/outcome-window.tsx) sends what buildOutcome returns to enq_save.
 *
 * Times are India time (+5:30, no daylight saving). Each center sets its own call days and parts of the day, and its
 * days off (closed days, and the days a person is away): a Calendar. Without one, the standard hours apply: Monday to
 * Saturday, Morning 9–12, Afternoon 12–3, Evening 3–6. Each try is one call in one window, and two tries never share
 * a window.
 */

const IST = 5.5 * 3600_000;
const DAY = 86_400_000;
const MINUTE = 60_000;

/** A part of the day: minutes from midnight, India time ("from" 540 is 9 am). */
export type CallWindow = { name: string; from: number; to: number };
/** When calls are made: days 0 Sunday … 6 Saturday, the parts of the day, and days off ("2026-12-25"). */
export type Calendar = { days: number[]; windows: CallWindow[]; off?: string[] };
export const standardCalendar: Calendar = {
  days: [1, 2, 3, 4, 5, 6],
  windows: [{ name: "Morning", from: 540, to: 720 }, { name: "Afternoon", from: 720, to: 900 }, { name: "Evening", from: 900, to: 1080 }],
};
export const dayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

/** "9 am", "12:30 pm": a time of day in minutes. */
export function timeText(minutes: number) {
  const h = Math.floor(minutes / 60) % 24; const m = minutes % 60;
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h < 12 ? "am" : "pm"}`;
}

/**
 * Why call hours can't be saved, or null when they can: one to six parts of the day, each named, at least 30 minutes
 * long, in order and not overlapping, and at least one call day.
 */
export function calendarProblem(c: { days: number[]; windows: CallWindow[] }): string | null {
  // Anything that isn't a list (a database array sent as text, say) falls back to the standard hours instead of failing.
  if (!Array.isArray(c.days) || !Array.isArray(c.windows) || c.windows.some(w => !w || typeof w.name !== "string")) return "Set the call days and parts of the day again.";
  if (!c.days.length) return "Choose at least one day for calls.";
  if (c.days.some(d => !Number.isInteger(d) || d < 0 || d > 6) || new Set(c.days).size !== c.days.length) return "Choose each day once.";
  if (!c.windows.length || c.windows.length > 6) return "Set one to six parts of the day.";
  for (const [i, w] of c.windows.entries()) {
    if (!w.name.trim() || w.name.trim().length > 20) return "Give each part of the day a short name.";
    if (!Number.isInteger(w.from) || !Number.isInteger(w.to) || w.from < 0 || w.to > 1440) return `Check the times of ${w.name.trim() || "each part of the day"}.`;
    if (w.to - w.from < 30) return `${w.name.trim()} must be at least 30 minutes long, and end after it starts.`;
    if (i && w.from < c.windows[i - 1].to) return `${w.name.trim()} starts before ${c.windows[i - 1].name.trim()} ends. Put them in order without overlaps.`;
  }
  if (new Set(c.windows.map(w => w.name.trim().toLowerCase())).size !== c.windows.length) return "Give each part of the day a different name.";
  return null;
}

/** A calendar that can be used: hours that fail calendarProblem fall back to the standard ones. */
const usable = (cal: Calendar): Calendar => calendarProblem(cal) ? { ...standardCalendar, off: cal.off } : cal;

export type Track = "new" | "hot" | "related" | "just" | "checkin" | "scheduled";
export type Label = "hot" | "related" | "just";

/**
 * Each track's tries, counted from when the track started: calendar days, or open days where `working`.
 * `startsAfter`: open days between the connected call and the track's first try.
 */
export const plans: Record<Track, { offsets: number[]; working?: boolean; startsAfter?: number; name: string }> = {
  new: { name: "New enquiry", offsets: [0, 0, 1, 2, 4, 7, 14, 30, 60, 90] },
  hot: { name: "Hot lead follow-up", offsets: [0, 1, 3], working: true, startsAfter: 2 },
  related: { name: "Related lead follow-up", offsets: [0, 1, 3], working: true, startsAfter: 4 },
  just: { name: "Just enquiry check-ins", offsets: [7, 8, 30, 31, 60, 61, 90, 91] },
  checkin: { name: "Check-in", offsets: [30, 60, 90] },
  scheduled: { name: "Scheduled call", offsets: [0, 1, 3], working: true },
};

/** Midnight India time of the day `ms` falls on. */
export const dayStart = (ms: number) => Math.floor((ms + IST) / DAY) * DAY - IST;
/** The India-time date of `ms`, "2026-12-08". */
export const istDate = (ms: number) => new Date(ms + IST).toISOString().slice(0, 10);
const weekday = (day: number) => new Date(day + IST).getUTCDay();
const isOpen = (day: number, cal: Calendar) => cal.days.includes(weekday(day)) && !cal.off?.includes(istDate(day));
// Two years of days off in a row can't happen (the ranges are at most 60 days), so the search always ends.
const searchDays = 730;
function addWorkingDays(day: number, n: number, cal: Calendar) {
  let d = day;
  for (let i = 0; i < searchDays && !isOpen(d, cal); i++) d += DAY;
  for (let left = n, i = 0; left > 0 && i < searchDays; i++) { d += DAY; if (isOpen(d, cal)) left--; }
  return d;
}

export type Slot = { start: number; end: number; window: number };
/** The window `ms` falls in, or the next one to start, on an open day. A slot starting before `ms` starts at `ms`. */
export function slotFrom(ms: number, calendar: Calendar = standardCalendar): Slot {
  const cal = usable(calendar);
  for (let day = dayStart(ms), i = 0; i < searchDays; day += DAY, i++) {
    if (!isOpen(day, cal)) continue;
    for (let w = 0; w < cal.windows.length; w++) {
      const start = day + cal.windows[w].from * MINUTE; const end = day + cal.windows[w].to * MINUTE;
      if (end > ms) return { start: Math.max(start, ms), end, window: w };
    }
  }
  return slotFrom(ms, { ...standardCalendar });
}
/** Window `w` on the India-time date "2026-12-09". */
export function slotOn(date: string, w: number, calendar: Calendar = standardCalendar): Slot {
  const cal = usable(calendar);
  const day = Date.parse(`${date}T00:00:00+05:30`);
  const win = cal.windows[w] ?? cal.windows[0];
  return { start: day + win.from * MINUTE, end: day + win.to * MINUTE, window: cal.windows[w] ? w : 0 };
}

/**
 * Why a call-later day and window can't be used, or null when it can: an open day (a call day that isn't a day off),
 * a window that hasn't ended yet, within 6 months.
 */
export function laterProblem(date: string, w: number, now: number, calendar: Calendar = standardCalendar): string | null {
  const cal = usable(calendar);
  const day = Date.parse(`${date}T00:00:00+05:30`);
  if (!date || Number.isNaN(day) || !cal.windows[w]) return "Choose a day and a part of the day.";
  if (!cal.days.includes(weekday(day))) return `${dayNames[weekday(day)]} isn't a call day here. Choose another day.`;
  if (cal.off?.includes(date)) return "That's a day off (the center is closed, or the person handling it is away). Choose another day.";
  if (day + cal.windows[w].to * MINUTE <= now) return "That time has passed. Choose a later part of the day or another day.";
  if (day > dayStart(now) + 180 * DAY) return "Choose a day within 6 months.";
  return null;
}
/** The India-time date of the next open day after `now`: the default for a call-later. */
export const nextWorkingDate = (now: number, calendar: Calendar = standardCalendar) => istDate(slotFrom(dayStart(now) + DAY, calendar).start);

/** When the next try of a track is due, or null when every try has been made. */
export function dueFor(track: Track, cycleAt: number, tries: number[], calendar: Calendar = standardCalendar): Slot | null {
  const cal = usable(calendar);
  const plan = plans[track] ?? plans.new;
  const offset = plan.offsets[tries.length];
  if (offset === undefined) return null;
  const base = dayStart(cycleAt);
  let earliest = Math.max(plan.working ? addWorkingDays(base, offset, cal) : base + offset * DAY, cycleAt);
  // Never in the window of the try before: the one it was made in, even on someone's day off (a colleague covering).
  if (tries.length) earliest = Math.max(earliest, slotFrom(tries[tries.length - 1], { ...cal, off: [] }).end);
  return slotFrom(earliest, cal);
}
export const triesLeft = (track: Track, tries: number) => Math.max(0, (plans[track] ?? plans.new).offsets.length - tries);

/** Starts a track now: where it begins, and its first try. */
export function startTrack(track: Track, now: number, returnTrack: Track | null = null, calendar: Calendar = standardCalendar) {
  const cal = usable(calendar);
  const after = plans[track].startsAfter;
  const cycle = after ? addWorkingDays(dayStart(now), after, cal) + cal.windows[0].from * MINUTE : now;
  return { track, return_track: returnTrack, cycle_at: new Date(cycle).toISOString(), tries: [] as number[], ...due(dueFor(track, cycle, [], cal)) };
}
const due = (slot: Slot | null) => ({ due_at: slot ? new Date(slot.start).toISOString() : null, due_end: slot ? new Date(slot.end).toISOString() : null });

/** What the stage bar shows for each label (1 New … 6 Sold); a label never moves someone back. */
export const labelStage: Record<Label, number> = { just: 2, related: 3, hot: 4 };

export const noConnectReasons = ["No answer", "Call declined", "Switched off", "Number unreachable", "Invalid number"];
export const lostReasons = ["Price", "Stock", "Payment", "Wants to think it over", "Bought elsewhere", "Went quiet", "Other"];
export const falseTypes = ["Spam or fake", "Wrong number"];
export const channels = { call: "Phone call", whatsapp: "WhatsApp" } as const;
export type Channel = keyof typeof channels;

export type Outcome =
  | { kind: "noconnect"; reason: string }
  | { kind: "connected"; label: Label }
  | { kind: "notint"; reason: string }
  | { kind: "false"; type: string };
export type OutcomeInput = Outcome & { channel: Channel; note?: string; later?: { date: string; window: number } | null; lostReason?: string };
/** The parts of an enquiry an outcome reads. */
export type OutcomeOf = { track: string; return_track?: string | null; cycle_at?: string | null; tries: number[]; stage: number; replies: number; first_contact_at?: string | null; qualified_at?: string | null };

/**
 * What happens when an unanswered try was the last of its track: New enquiry and Check-in end as Unreachable (a lost
 * reason is needed), Just enquiry closes as Still deciding, Hot and Related move to Check-in, and a call-later goes
 * back to the track it interrupted.
 */
export function afterLastTry(e: Pick<OutcomeOf, "track" | "return_track">): { close: "NOREPLY" | "UNQUALIFIED"; text: string } | { next: Track; text: string } {
  const track = (e.track in plans ? e.track : "new") as Track;
  if (track === "new" || track === "checkin") return { close: "NOREPLY", text: "This was the last try, so the enquiry will close as Unreachable." };
  if (track === "just") return { close: "UNQUALIFIED", text: "This was the last check-in, so the enquiry will close as Still deciding." };
  if (track === "scheduled") { const back = (e.return_track && e.return_track in plans && e.return_track !== "scheduled" ? e.return_track : "checkin") as Track; return { next: back, text: `This was the last try, so it goes back to ${plans[back].name}.` }; }
  return { next: "checkin", text: "This was the last try, so it moves to Check-in (in 30 days)." };
}
/** Whether this unanswered try would be the last one of the track. */
export const isLastTry = (e: Pick<OutcomeOf, "track" | "tries">) => triesLeft((e.track in plans ? e.track : "new") as Track, e.tries.length) <= 1;

export type Built = { set: Record<string, unknown>; events: Array<[string, string?]>; extra: Record<string, unknown>; done: string };
/** Everything saving one call outcome changes, as enq_save expects it. */
export function buildOutcome(e: OutcomeOf, input: OutcomeInput, now: number, calendar: Calendar = standardCalendar): Built {
  const cal = usable(calendar);
  const note = input.note?.trim() ?? "";
  const via = channels[input.channel];
  const iso = new Date(now).toISOString();
  const closed = { closed_at: iso, due_at: null, due_end: null, review: false, ask_loss: false };
  const detail = (...parts: Array<string | undefined>) => parts.filter(Boolean).join(" · ");
  let built: Built;

  if (input.kind === "noconnect") {
    const tries = [...e.tries, now];
    const track = (e.track in plans ? e.track : "new") as Track;
    const slot = dueFor(track, e.cycle_at ? Date.parse(e.cycle_at) : now, tries, cal);
    const event: [string, string?] = [`Couldn't connect · ${via}`, detail(input.reason, note)];
    // Asked to be called later: the tries pause (the block below sets when), so even a last try doesn't close it.
    if (slot || input.later) built = { set: { tries, ...due(slot) }, events: [event], extra: {}, done: "Outcome saved" };
    else {
      const last = afterLastTry(e);
      if ("close" in last && last.close === "NOREPLY") built = { set: { ...closed, tries, status: "NOREPLY", lost_reason: input.lostReason ?? "Went quiet", lost_detail: input.reason }, events: [event, ["Unreachable", input.lostReason]], extra: { close_items: true }, done: "Closed as unreachable" };
      else if ("close" in last) built = { set: { ...closed, tries, status: "UNQUALIFIED", lost_detail: "Still deciding" }, events: [event, ["Closed", "Still deciding"]], extra: { close_items: true }, done: "Closed as still deciding" };
      else built = { set: { ...startTrack(last.next, now, null, cal) }, events: [event, ["Moved to", plans[last.next].name]], extra: {}, done: `Moved to ${plans[last.next].name.toLowerCase()}` };
    }
  } else if (input.kind === "connected") {
    const words = { hot: "Hot lead", related: "Related lead", just: "Just enquiry" }[input.label];
    built = {
      set: {
        label: input.label, stage: Math.max(e.stage, labelStage[input.label]), first_contact_at: e.first_contact_at ?? iso, replies: e.replies + 1,
        ...(input.label !== "just" && !e.qualified_at ? { qualified_at: iso } : {}), ask_loss: false, ...startTrack(input.label, now, null, cal),
      },
      events: [[`Connected · ${via}`, detail(words, note)]], extra: { contacted: true }, done: `Marked ${words.toLowerCase()}`,
    };
  } else if (input.kind === "notint") {
    built = { set: { ...closed, status: "LOST", lost_reason: input.reason, lost_detail: note || null, first_contact_at: e.first_contact_at ?? iso, stage: Math.max(e.stage, 2) }, events: [[`Connected · ${via}`, detail("Not interested", input.reason, note)]], extra: { close_items: true, contacted: true }, done: "Closed as not interested" };
  } else {
    built = { set: { ...closed, status: "FALSE", false_type: input.type }, events: [[`False lead · ${via}`, detail(input.type, note)]], extra: { keep_prior: true, close_items: true }, done: "Marked as a false lead" };
  }

  // "Call me later" pauses the tries: a fresh cycle from the chosen day and window, then back to the track it was on.
  if (input.later && built.set.status === undefined) {
    const back = (built.set.track ?? (e.track === "scheduled" ? e.return_track : e.track) ?? "new") as Track;
    const slot = slotOn(input.later.date, input.later.window, cal);
    built.set = { ...built.set, track: "scheduled", return_track: back === "scheduled" ? "checkin" : back, cycle_at: new Date(slot.start).toISOString(), tries: [], ...due(slot) };
    built.events.push(["Asked to be called later", `${input.later.date} · ${cal.windows[slot.window].name}`]);
    built.done = "Outcome saved. Call later is set";
  }
  return built;
}

/* ---------------------------------------------------------------- days off */

/** A day off as the app sends it: the whole center closed (userId null) or one person away, from…to inclusive. */
export type DayOff = { id: string; centerId: string; userId: number | null; from: string; to: string; reason: string; moved: number };
/** Every India-time date from `from` to `to` ("2026-12-08"), at most 61. */
export function datesBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = Date.parse(`${from}T00:00:00Z`), end = Date.parse(`${to}T00:00:00Z`); d <= end && out.length < 61; d += DAY) out.push(new Date(d).toISOString().slice(0, 10));
  return out;
}
/**
 * The calendar one enquiry's calls follow: its center's hours (standard without a center), the days that center is
 * closed, and the days the person handling it is away from that center. An absence belongs to one center: a manager
 * marks someone away only at the centers they manage.
 */
export function calendarWith(hours: { days: number[]; windows: CallWindow[] } | undefined, daysOff: DayOff[], centerId?: string | null, ownerId?: string | number | null): Calendar {
  const owner = ownerId === undefined || ownerId === null ? null : String(ownerId);
  const off = daysOff.filter(d => d.centerId === centerId && (d.userId === null || String(d.userId) === owner)).flatMap(d => datesBetween(d.from, d.to));
  return { ...(hours && !calendarProblem(hours) ? hours : standardCalendar), off: [...new Set(off)] };
}
