"use client";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { forgetPendingCall, readPendingCall, type PendingCall } from "@/components/enquiries/pending-call";
import { enq, enquiryNo, type Enquiry, type SaveResult } from "@/components/enquiries/shared";
import {
  afterLastTry, buildOutcome, channels, dueFor, falseTypes, isLastTry, laterProblem, lostReasons, nextWorkingDate, noConnectReasons, plans, slotFrom, timeText, triesLeft,
  type Channel, type Label, type OutcomeInput, type Track,
} from "@/lib/enquiry-schedule";
import { calendarFor, refreshOrgIfOld, useOrg } from "@/components/org/shared";
import { cn } from "@/lib/utils";
import { DateField } from "@/components/ui/date-field";

const ist = { timeZone: "Asia/Kolkata" } as const;
/** The time a save happens (read when Save is pressed, not while drawing). */
const clock = () => Date.now();
const field = "h-11 w-full rounded-xl border border-input bg-surface px-3 text-base outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 sm:text-sm";
const dayText = (ms: number) => new Date(ms).toLocaleDateString("en-IN", { ...ist, weekday: "short", day: "numeric", month: "short" });
const todayIso = (plusDays = 0) => new Date(Date.now() + 5.5 * 3600_000 + plusDays * 86_400_000).toISOString().slice(0, 10);

/**
 * Lives in the app frame: opens the Update call outcome window when Call or WhatsApp is tapped anywhere (or Update
 * outcome), and again when the app comes back after the phone reloaded it, until the outcome is saved or closed.
 */
export function OutcomeHost() {
  const [call, setCall] = useState<PendingCall | null>(null);
  useEffect(() => {
    const restore = () => { if (document.visibilityState === "visible") setCall(current => current ?? readPendingCall()); };
    const onOpen = (event: Event) => setCall((event as CustomEvent<PendingCall>).detail);
    restore();
    window.addEventListener("call-outcome", onOpen);
    document.addEventListener("visibilitychange", restore);
    return () => { window.removeEventListener("call-outcome", onOpen); document.removeEventListener("visibilitychange", restore); };
  }, []);
  const close = useCallback(() => { forgetPendingCall(); setCall(null); }, []);
  if (!call) return null;
  return <OutcomeWindow key={`${call.id}:${call.at}`} call={call} onClose={close} />;
}

type Choice = Label | "notint" | "false";
const choices: Array<[Choice, string]> = [["hot", "Hot lead"], ["related", "Related lead"], ["just", "Just enquiry"], ["notint", "Not interested"], ["false", "False lead"]];

/** Design option A: Couldn't connect or Connected, then the details, the try count and Save outcome. */
function OutcomeWindow({ call, onClose }: { call: PendingCall; onClose: () => void }) {
  const [e, setE] = useState<Enquiry | null>(null);
  const [gone, setGone] = useState("");
  const [busy, setBusy] = useState(false);
  const [connected, setConnected] = useState(Boolean(call.preset?.connected ?? call.preset?.label));
  const [channel, setChannel] = useState<Channel>(call.channel);
  const [reason, setReason] = useState(noConnectReasons[0]);
  const [choice, setChoice] = useState<Choice | "">(call.preset?.label ?? "");
  const [why, setWhy] = useState(lostReasons[0]);
  const [falseType, setFalseType] = useState(falseTypes[0]);
  const [lostReason, setLostReason] = useState("Went quiet");
  const [note, setNote] = useState("");
  const [later, setLater] = useState(false);
  // Empty until changed: the next open day of this enquiry's calendar.
  const [laterDate, setLaterDate] = useState("");
  const [laterName, setLaterName] = useState("");
  const [problem, setProblem] = useState<{ on: string; text: string } | null>(null);

  const load = useCallback(() => enq<Enquiry | null>("enq_get", { id: call.id }).then(found => {
    if (!found || found.status !== "OPEN") setGone("This enquiry no longer needs a follow-up. It was closed or moved.");
    else { setE(found); setGone(""); }
  }, () => setGone("Couldn't load this enquiry. Check your connection and try again.")), [call.id]);
  useEffect(() => { void load(); }, [load]);

  // This enquiry's calendar: its center's call hours and closed days, and the days its handler is away.
  const org = useOrg();
  // Hours and days off saved elsewhere since this device last asked.
  useEffect(() => { refreshOrgIfOld(); }, []);
  const cal = calendarFor(org, e?.center_id, e?.owner_id);
  // The window this call counts in: "recorded as Morning · Tue 8 Dec · 9 am–12 pm".
  // When the window opened: the moment this call is recorded against.
  const [now] = useState(() => Date.now());
  // Judged by the center's hours and closed days, not the handler's absence: a colleague may cover their calls.
  const centerCal = calendarFor(org, e?.center_id, null);
  const slot = slotFrom(now, centerCal);
  const w = centerCal.windows[slot.window];
  const heading = `${enquiryNo(call.no)} · ${slot.start === now ? `recorded as ${w.name} · ${dayText(now)} · ${timeText(w.from)}–${timeText(w.to)}` : `outside call hours · ${dayText(now)}`}`;
  const laterDay = laterDate || nextWorkingDate(now, cal);
  // Kept by name, so hours that reload meanwhile can't swap it for another part of the day.
  const laterPart = Math.max(0, cal.windows.findIndex(w => w.name === laterName));

  const track = (e && e.track in plans ? e.track : "new") as Track;
  const closing = connected && (choice === "notint" || choice === "false");
  const last = e && !connected ? isLastTry(e) : false;
  const ending = e && last ? afterLastTry(e) : null;
  const unreachable = ending && "close" in ending && ending.close === "NOREPLY";

  function input(): OutcomeInput | null {
    if (connected && !choice) { setProblem({ on: "choice", text: "Choose how the call went." }); return null; }
    if (connected && !note.trim() && (choice === "hot" || choice === "related" || choice === "just")) { setProblem({ on: "note", text: "Add a note about the call." }); return null; }
    const laterIssue = later && !closing ? laterProblem(laterDay, laterPart, clock(), cal) : null;
    if (laterIssue) { setProblem({ on: "later", text: laterIssue }); return null; }
    const base = { channel, note, later: later && !closing ? { date: laterDay, window: laterPart } : null, lostReason };
    if (!connected) return { ...base, kind: "noconnect", reason };
    if (choice === "notint") return { ...base, kind: "notint", reason: why };
    if (choice === "false") return { ...base, kind: "false", type: falseType };
    return { ...base, kind: "connected", label: choice as Label };
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!e || busy) return;
    const value = input(); if (!value) return;
    const built = buildOutcome({ ...e, tries: e.tries ?? [], return_track: e.return_track, cycle_at: e.cycle_at }, value, clock(), cal);
    setBusy(true);
    try {
      const result = await enq<SaveResult>("enq_save", { id: e.id, version: e.version, set: built.set, events: built.events, ...built.extra });
      if (result.conflict) { toast.error("Someone else changed this enquiry just now. The latest is shown: check and save again."); await load(); return; }
      toast.success(`${enquiryNo(e.no)}: ${built.done.charAt(0).toLowerCase()}${built.done.slice(1)}`);
      window.dispatchEvent(new CustomEvent<string>("enquiry-changed", { detail: e.id }));
      onClose();
    } catch (saveError) { toast.error(saveError instanceof Error ? saveError.message : "Couldn't save. Nothing was changed."); }
    finally { setBusy(false); }
  }

  // What happens next, in words.
  let next = "";
  if (e && !connected) {
    if (ending) next = ending.text;
    else { const left = triesLeft(track, (e.tries?.length ?? 0) + 1); next = `${left} ${left === 1 ? "try" : "tries"} will remain on this schedule (${plans[track].name}).`; }
  } else if (e && connected && (choice === "hot" || choice === "related" || choice === "just") && !later) {
    const after = plans[choice].startsAfter;
    const first = after ? null : dueFor(choice, now, [], cal);
    next = `Next: ${plans[choice].name}${first ? `, from ${dayText(first.start)}` : `, first call in ${after} working days`}.`;
  }

  return <Sheet title="Update call outcome" onClose={onClose} className="sm:max-w-lg">
    <p className="-mt-3 mb-4 text-sm text-slate-500">{heading}</p>
    {gone ? <div className="space-y-4"><p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{gone}</p><Button variant="outline" className="h-11 w-full rounded-xl" onClick={onClose}>Close</Button></div>
      : !e ? <div aria-busy="true" className="h-72 animate-pulse rounded-xl bg-slate-100" />
      : <form noValidate onSubmit={event => void submit(event)} className="space-y-4">
        <div role="radiogroup" aria-label="Did you get through?" className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
          {([[false, "Couldn't connect"], [true, "Connected"]] as const).map(([value, text]) => <button key={text} type="button" role="radio" aria-checked={connected === value} onClick={() => { setConnected(value); setProblem(null); }}
            className={cn("h-11 rounded-lg text-[15px] font-semibold", connected === value ? cn("bg-surface shadow-sm", value ? "text-emerald-800" : "text-amber-800") : "text-slate-600")}>{text}</button>)}
        </div>
        <label className="grid gap-1.5 text-sm font-medium">Communication channel
          <select value={channel} onChange={event => setChannel(event.target.value as Channel)} className={field}>{Object.entries(channels).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>

        {!connected && <label className="grid gap-1.5 text-sm font-medium">What happened?
          <select value={reason} onChange={event => setReason(event.target.value)} className={field}>{noConnectReasons.map(r => <option key={r}>{r}</option>)}</select></label>}

        {connected && <>
          <label className="grid gap-1.5 text-sm font-medium">How did it go?
            <select value={choice} onChange={event => { setChoice(event.target.value as Choice); setProblem(null); }} className={field} aria-invalid={problem?.on === "choice"}>
              <option value="" disabled>Choose a label</option>{choices.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
            {problem?.on === "choice" && <span role="alert" className="font-normal text-rose-700">{problem.text}</span>}</label>
          {choice === "notint" && <label className="grid gap-1.5 text-sm font-medium">Why not?
            <select value={why} onChange={event => setWhy(event.target.value)} className={field}>{lostReasons.map(r => <option key={r}>{r}</option>)}</select></label>}
          {choice === "false" && <label className="grid gap-1.5 text-sm font-medium">What kind?
            <select value={falseType} onChange={event => setFalseType(event.target.value)} className={field}>{falseTypes.map(r => <option key={r}>{r}</option>)}</select></label>}
        </>}

        <label className="grid gap-1.5 text-sm font-medium">{connected && choice && choice !== "notint" && choice !== "false" ? "Notes" : "Remarks (optional)"}
          <textarea value={note} onChange={event => { setNote(event.target.value); setProblem(null); }} rows={3} maxLength={500} aria-invalid={problem?.on === "note"}
            placeholder={connected ? "What did they ask about? What happens next?" : "Add any useful context from this contact attempt."} className="w-full rounded-xl border border-input bg-surface px-3 py-2 text-base outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 sm:text-sm" />
          {problem?.on === "note" && <span role="alert" className="font-normal text-rose-700">{problem.text}</span>}</label>

        {!closing && <div className="rounded-xl border p-3">
          <label className="flex min-h-8 items-center gap-3 text-sm font-medium"><input type="checkbox" checked={later} onChange={event => setLater(event.target.checked)} className="size-5 accent-[var(--color-brand)]" />Asked to be called later</label>
          {later && <div className="mt-3 grid gap-2 sm:grid-cols-2">
            <label className="grid gap-1.5 text-sm font-medium">Day<DateField hint="Pick a day" value={laterDay} min={todayIso()} max={todayIso(180)} onChange={event => { setLaterDate(event.target.value); setProblem(null); }} aria-invalid={problem?.on === "later"} /></label>
            <label className="grid gap-1.5 text-sm font-medium">Part of the day<select value={laterPart} onChange={event => { setLaterName(cal.windows[Number(event.target.value)]?.name ?? ""); setProblem(null); }} className={field}>
              {cal.windows.map((w, i) => <option key={w.name} value={i}>{w.name} ({timeText(w.from)}–{timeText(w.to)})</option>)}</select></label>
            {problem?.on === "later" && <p role="alert" className="text-sm text-rose-700 sm:col-span-2">{problem.text}</p>}
            <p className="text-xs text-slate-500 sm:col-span-2">The tries pause until then, then carry on.</p>
          </div>}
        </div>}

        {unreachable && !later && <label className="grid gap-1.5 text-sm font-medium">Why do you think it went cold?
          <select value={lostReason} onChange={event => setLostReason(event.target.value)} className={field}>{lostReasons.map(r => <option key={r}>{r}</option>)}</select></label>}
        {next && !(later && !closing) && <p className={cn("rounded-xl px-3 py-2.5 text-sm", last ? "bg-rose-50 text-rose-800" : "bg-amber-50 text-amber-900")}>{next}</p>}
        {closing && <p className="rounded-xl bg-slate-100 px-3 py-2.5 text-sm text-slate-700">{choice === "false" ? "The enquiry closes as a false lead and is kept out of the sales figures." : "The enquiry closes as not interested."}</p>}

        <div className="sticky bottom-0 -mx-5 flex gap-2 border-t bg-surface px-5 pt-3 pb-1 sm:-mx-6 sm:px-6">
          <Button type="button" variant="outline" className="h-12 rounded-xl px-5" onClick={onClose}>Close</Button>
          <Button type="submit" disabled={busy} className="h-12 flex-1 rounded-xl text-[15px] font-semibold">{busy ? "Saving…" : "Save outcome"}</Button>
        </div>
      </form>}
  </Sheet>;
}
