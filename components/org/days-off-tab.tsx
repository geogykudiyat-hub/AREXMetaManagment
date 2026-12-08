"use client";
import { useState } from "react";
import { CalendarOff, Plus, Trash2, UserX } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet } from "@/components/ui/sheet";
import { errorText, orgSave, type CenterDetail } from "@/components/org/shared";
import { calendarProblem, dayNames, istDate, timeText, type CallWindow, type DayOff } from "@/lib/enquiry-schedule";
import { cn } from "@/lib/utils";

/**
 * Design option A (8 Dec): the "Hours and days off" tab of a center. Call hours (the days calls are made and the parts
 * of the day), closed days and staff away. Its manager and administrators change them. Adding a day off moves the
 * open calls due then to the next open day.
 */
export function DaysOffTab({ detail, onSaved }: { detail: CenterDetail; onSaved: () => Promise<void> }) {
  const [adding, setAdding] = useState<"closed" | "away" | null>(null);
  const closed = detail.daysOff.filter(d => d.userId === null);
  const away = detail.daysOff.filter(d => d.userId !== null);
  const names = new Map(detail.staff.map(s => [s.id, s.name]));
  return <div className="grid items-start gap-4 lg:grid-cols-2">
    <CallHours key={JSON.stringify([detail.center.callDays, detail.center.callWindows])} detail={detail} onSaved={onSaved} />
    <div className="grid gap-4">
      <DaysOffCard title="Closed days" icon={<CalendarOff className="size-5" aria-hidden />} empty="No closed days coming up."
        hint="Holidays and other days the center is shut. Calls due then move to the next open day." items={closed} add="Add closed day" onAdd={() => setAdding("closed")}
        label={d => d.reason || "Closed"} centerId={detail.center.id} onSaved={onSaved} />
      <DaysOffCard title="Staff away" icon={<UserX className="size-5" aria-hidden />} empty="Nobody is marked away."
        hint="Leave, sick days and days off at this center. Their calls here move to their next working day." items={away} add="Mark someone away" onAdd={() => setAdding("away")}
        label={d => `${names.get(d.userId!) ?? "Someone"}${d.reason ? ` · ${d.reason}` : ""}`} centerId={detail.center.id} onSaved={onSaved} />
    </div>
    {adding && <AddDayOff kind={adding} detail={detail} onClose={() => setAdding(null)} onSaved={onSaved} />}
  </div>;
}

/* ---------------------------------------------------------------- call hours */

// Monday first, as the week is read here.
const weekOrder = [1, 2, 3, 4, 5, 6, 0];
const toMinutes = (time: string) => { const [h, m] = time.split(":").map(Number); return Number.isInteger(h) && Number.isInteger(m) ? h * 60 + m : NaN; };
const toTime = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
const card = "rounded-2xl border bg-surface p-4 sm:p-5";

function CallHours({ detail, onSaved }: { detail: CenterDetail; onSaved: () => Promise<void> }) {
  const savedDays = detail.center.callDays; const savedWindows = detail.center.callWindows;
  const [days, setDays] = useState<number[]>(savedDays);
  const [rows, setRows] = useState(savedWindows.map(w => ({ name: w.name, from: toTime(w.from), to: toTime(w.to) })));
  const [busy, setBusy] = useState(false); const [problem, setProblem] = useState("");
  const windows: CallWindow[] = rows.map(r => ({ name: r.name.trim(), from: toMinutes(r.from), to: toMinutes(r.to) })).sort((a, b) => a.from - b.from);
  // Compared field by field (the database may keep a part of the day's keys in another order).
  const key = (d: number[], w: CallWindow[]) => [...d].sort().join(",") + "|" + w.map(x => `${x.name}/${x.from}/${x.to}`).join(";");
  const dirty = key(days, windows) !== key(savedDays, savedWindows);
  const update = (i: number, change: Partial<(typeof rows)[number]>) => { setRows(rows.map((r, j) => j === i ? { ...r, ...change } : r)); setProblem(""); };
  async function save() {
    const issue = windows.some(w => Number.isNaN(w.from) || Number.isNaN(w.to)) ? "Fill in both times of each part of the day." : calendarProblem({ days, windows });
    if (issue) { setProblem(issue); return; }
    setBusy(true);
    try {
      const { moved = 0 } = await orgSave({ action: "call_hours", centerId: detail.center.id, days, windows }) as { moved?: number };
      toast.success(`Call hours saved. ${moved ? `${moved} planned ${moved === 1 ? "call was" : "calls were"} moved into the new hours.` : "No planned calls needed moving."}`);
      await onSaved();
    }
    catch (e) { setProblem(errorText(e)); }
    finally { setBusy(false); }
  }
  return <section aria-labelledby="hours-title" className={card}>
    <h3 id="hours-title" className="text-lg font-bold">Call hours</h3>
    <p className="text-sm text-slate-600">Follow-up calls are planned only on these days and in these parts of the day. Staff pick from them for &quot;Call later&quot;.</p>
    <fieldset className="mt-4">
      <legend className="text-sm font-medium">Days for calls</legend>
      <div className="mt-2 flex flex-wrap gap-2">
        {weekOrder.map(d => { const on = days.includes(d); return <button key={d} type="button" aria-pressed={on} aria-label={dayNames[d]} onClick={() => { setDays(on ? days.filter(x => x !== d) : [...days, d]); setProblem(""); }}
          className={cn("h-11 min-w-12 rounded-xl border px-3 text-sm font-medium", on ? "border-brand bg-brand text-white" : "bg-surface text-slate-700 hover:bg-brand-softer")}>{dayNames[d].slice(0, 3)}</button>; })}
      </div>
    </fieldset>
    <fieldset className="mt-5">
      <legend className="text-sm font-medium">Parts of the day</legend>
      <ul className="mt-2 grid gap-2">
        {/* Name and remove on one row, the two times under them (one under the other on the narrowest phones). */}
        {rows.map((r, i) => <li key={i} className="grid grid-cols-1 items-end gap-2 rounded-xl border p-2.5 min-[400px]:grid-cols-2">
          <div className="flex items-end gap-2 min-[400px]:col-span-2">
            <label className="grid min-w-0 flex-1 gap-1 text-xs font-medium text-slate-600">Name
              <Input value={r.name} maxLength={20} onChange={e => update(i, { name: e.target.value })} placeholder="Morning" className="h-11 text-base sm:text-sm" /></label>
            <Button type="button" variant="ghost" aria-label={`Remove ${r.name || "this part of the day"}`} disabled={rows.length === 1} onClick={() => { setRows(rows.filter((_, j) => j !== i)); setProblem(""); }}
              className="size-11 shrink-0 text-slate-500"><Trash2 /></Button>
          </div>
          <label className="grid min-w-0 gap-1 text-xs font-medium text-slate-600">From<Input type="time" step={900} value={r.from} onChange={e => update(i, { from: e.target.value })} className="h-11 text-base sm:text-sm" /></label>
          <label className="grid min-w-0 gap-1 text-xs font-medium text-slate-600">To<Input type="time" step={900} value={r.to} onChange={e => update(i, { to: e.target.value })} className="h-11 text-base sm:text-sm" /></label>
        </li>)}
      </ul>
      {rows.length < 6 && <Button type="button" variant="ghost" className="mt-2 h-11 rounded-xl text-brand-text" onClick={() => { const last = windows.at(-1)?.to ?? 540; setRows([...rows, { name: "", from: toTime(Math.min(last, 1380)), to: toTime(Math.min(last + 120, 1440 - 1)) }]); }}><Plus />Add a part of the day</Button>}
    </fieldset>
    {problem && <p role="alert" className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">{problem}</p>}
    {dirty && <div className="mt-4 flex gap-2">
      <Button type="button" variant="outline" className="h-11 rounded-xl" onClick={() => { setDays(savedDays); setRows(savedWindows.map(w => ({ name: w.name, from: toTime(w.from), to: toTime(w.to) }))); setProblem(""); }}>Undo</Button>
      <Button type="button" disabled={busy} onClick={() => void save()} className="h-11 flex-1 rounded-xl font-semibold">{busy ? "Saving…" : "Save call hours"}</Button>
    </div>}
    {!dirty && <p className="mt-4 text-xs text-slate-500">{savedWindows.map(w => `${w.name} ${timeText(w.from)}–${timeText(w.to)}`).join(" · ")}</p>}
  </section>;
}

/* ---------------------------------------------------------------- days off */

const dateText = (date: string, weekday = true) => new Date(`${date}T00:00:00+05:30`).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", ...(weekday ? { weekday: "short" } : {}), day: "numeric", month: "short" });
const rangeText = (d: DayOff) => d.from === d.to ? dateText(d.from) : `${dateText(d.from)} – ${dateText(d.to)}`;

function DaysOffCard({ title, icon, hint, empty, items, add, onAdd, label, centerId, onSaved }: {
  title: string; icon: React.ReactNode; hint: string; empty: string; items: DayOff[]; add: string; onAdd: () => void; label: (d: DayOff) => string; centerId: string; onSaved: () => Promise<void>;
}) {
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [today] = useState(() => istDate(Date.now()));
  async function remove(id: string) {
    setBusy(true);
    try { await orgSave({ action: "day_off_remove", centerId, id }); toast.success("Removed. Calls already moved stay where they are."); setConfirming(null); await onSaved(); }
    catch (e) { toast.error(errorText(e)); }
    finally { setBusy(false); }
  }
  return <section className={card} aria-label={title}>
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div className="min-w-0 flex-1 basis-48"><h3 className="flex items-center gap-2 text-lg font-bold">{icon}{title}</h3><p className="text-sm text-slate-600">{hint}</p></div>
      <Button type="button" variant="outline" className="h-11 rounded-xl" onClick={onAdd}><Plus />{add}</Button>
    </div>
    {!items.length ? <p className="mt-3 text-sm text-slate-500">{empty}</p> : <ul className="mt-3 divide-y">
      {items.map(d => <li key={d.id} className="py-2.5">
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="truncate font-medium">{label(d)}{d.from <= today && <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">Now</span>}</p>
            <p className="text-sm text-slate-500">{rangeText(d)}{d.moved ? ` · ${d.moved} ${d.moved === 1 ? "call" : "calls"} moved` : ""}</p>
          </div>
          {confirming !== d.id && <Button type="button" variant="ghost" aria-label={`Remove ${label(d)}, ${rangeText(d)}`} className="size-11 text-slate-500" onClick={() => setConfirming(d.id)}><Trash2 /></Button>}
        </div>
        {confirming === d.id && <div className="mt-2 rounded-xl bg-slate-50 p-3 text-sm">
          <p>Remove this? Calls already moved stay where they are.</p>
          <div className="mt-2 flex gap-2">
            <Button type="button" variant="outline" className="h-10 rounded-xl" onClick={() => setConfirming(null)}>Keep</Button>
            <Button type="button" disabled={busy} className="h-10 rounded-xl bg-rose-700 text-white hover:bg-rose-800" onClick={() => void remove(d.id)}>{busy ? "Removing…" : "Remove"}</Button>
          </div>
        </div>}
      </li>)}
    </ul>}
  </section>;
}

function AddDayOff({ kind, detail, onClose, onSaved }: { kind: "closed" | "away"; detail: CenterDetail; onClose: () => void; onSaved: () => Promise<void> }) {
  const [today] = useState(() => istDate(Date.now()));
  const people = detail.staff.filter(s => s.active);
  const [person, setPerson] = useState(kind === "away" ? String(people.find(p => !p.me)?.id ?? people[0]?.id ?? "") : "");
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false); const [problem, setProblem] = useState("");
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (kind === "away" && !person) { setProblem("Choose who is away."); return; }
    if (!from || !to || from < today) { setProblem("Choose today or a later day."); return; }
    if (to < from) { setProblem("The last day can't be before the first."); return; }
    setBusy(true);
    try {
      const result = await orgSave({ action: "day_off_add", centerId: detail.center.id, userId: kind === "away" ? Number(person) : null, from, to, reason }) as { moved?: number };
      const moved = result.moved ?? 0;
      toast.success(`${kind === "closed" ? "Closed day added" : "Marked away"}. ${moved ? `${moved} ${moved === 1 ? "call" : "calls"} moved to the next open day.` : "No calls needed moving."}`);
      onClose(); await onSaved();
    } catch (e) { setProblem(errorText(e)); }
    finally { setBusy(false); }
  }
  return <Sheet title={kind === "closed" ? `Close ${detail.center.name}` : "Mark someone away"} onClose={onClose} className="sm:max-w-md">
    <form noValidate onSubmit={event => void submit(event)} className="space-y-4">
      {kind === "away" && <label className="grid gap-1.5 text-sm font-medium">Who
        <select value={person} onChange={e => { setPerson(e.target.value); setProblem(""); }} className="h-11 rounded-xl border border-input bg-surface px-3 text-base sm:text-sm">
          {people.map(p => <option key={p.id} value={p.id}>{p.name}{p.me ? " (you)" : ""}</option>)}</select></label>}
      <div className="grid grid-cols-2 gap-2">
        <label className="grid gap-1.5 text-sm font-medium">From<Input type="date" value={from} min={today} onChange={e => { setFrom(e.target.value); if (to < e.target.value) setTo(e.target.value); setProblem(""); }} className="h-11 text-base sm:text-sm" /></label>
        <label className="grid gap-1.5 text-sm font-medium">To<Input type="date" value={to} min={from || today} onChange={e => { setTo(e.target.value); setProblem(""); }} className="h-11 text-base sm:text-sm" /></label>
      </div>
      <label className="grid gap-1.5 text-sm font-medium">Reason <span className="text-xs font-normal text-slate-500">{kind === "closed" ? "Optional · shown in the moved calls' history" : "Optional · seen only by managers and that person"}</span>
        <Input value={reason} maxLength={60} onChange={e => setReason(e.target.value)} placeholder={kind === "closed" ? "Diwali" : "Sick leave"} className="h-11 text-base sm:text-sm" /></label>
      <p className="rounded-xl bg-brand-softer p-3 text-sm text-slate-700">{kind === "closed" ? "Open calls due at this center on these days" : "Their open calls here due on these days"}{from === today ? ", and any already overdue," : ""} move to the first call time of the next open day. Removing this later doesn&apos;t move them back.</p>
      {problem && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">{problem}</p>}
      <Button type="submit" disabled={busy} className="h-12 w-full rounded-xl text-[15px] font-semibold">{busy ? "Saving…" : kind === "closed" ? "Close and move calls" : "Mark away and move calls"}</Button>
    </form>
  </Sheet>;
}
