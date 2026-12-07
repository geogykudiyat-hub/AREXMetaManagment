"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ChevronLeft, Copy, ImageUp, KeyRound, ListChecks, Pencil, Plus, RefreshCw, Trash2, UserCheck, UserPlus, UserMinus, UserX } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet } from "@/components/ui/sheet";
import { LogoTile } from "@/components/brand-logo";
import { CategoriesSheet, CenterLogoSheet, CenterSheet, DeleteSheet } from "@/components/org/center-parts";
import { CenterMeta } from "@/components/meta-ads/center-meta";
import { ThemePicker } from "@/components/org/theme-picker";
import { errorText, field, loadCenter, logoUrl, orgSave, rupees, type CenterDetail } from "@/components/org/shared";
import { cn } from "@/lib/utils";

/** Meta won't show ads to a customer list smaller than this (as in lib/meta-lists.ts). */
const metaMinimumPeople = 100;

type Person = CenterDetail["staff"][number];
const roleNames = { manager: "Manager", sales: "Sales" } as const;

/**
 * One center: its value tiers (set by its manager) and its staff. Tiers and staff sit side by side on a laptop.
 * Administrators also change its logo and categories here, and can delete it.
 */
export function CenterScreen({ id }: { id: string }) {
  const [detail, setDetail] = useState<CenterDetail | null>(null);
  const [error, setError] = useState("");
  const [sheet, setSheet] = useState<"edit" | "add" | "logo" | "categories" | "delete" | Person | null>(null);
  const router = useRouter();
  const [password, setPassword] = useState<{ name: string; password: string } | null>(null);
  // "Staff and tiers", "Theme" (its manager and administrators) or "Meta Ads" (administrators; ?tab=meta opens it, e.g.
  // from Meta Ads → Flow).
  const asked = useSearchParams().get("tab");
  const [tab, setTab] = useState<"team" | "theme" | "meta">(asked === "meta" || asked === "theme" ? asked : "team");

  const reload = useCallback(() => loadCenter(id).then(next => { setDetail(next); setError(""); }, e => setError(errorText(e, "Couldn't load this center."))), [id]);
  useEffect(() => { void reload(); }, [reload]);

  const back = <Link href="/setup" className="-ml-2 inline-flex h-11 items-center gap-1 rounded-lg px-2 text-sm font-medium text-brand-text hover:bg-brand-softer"><ChevronLeft className="size-4" aria-hidden />Institutions Setup</Link>;
  if (error) return <main className="mx-auto w-full max-w-6xl px-4 py-5 sm:px-6">{back}<p role="alert" className="mt-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</p></main>;
  if (!detail) return <main className="mx-auto w-full max-w-6xl px-4 py-5 sm:px-6"><div className="h-10 w-40 animate-pulse rounded-lg bg-slate-100" /><div className="mt-4 grid gap-4 lg:grid-cols-2"><div className="h-64 animate-pulse rounded-2xl bg-slate-100" /><div className="h-64 animate-pulse rounded-2xl bg-slate-100" /></div></main>;
  const { center } = detail;
  const working = detail.staff.filter(s => s.active);
  const inactive = detail.staff.filter(s => !s.active);
  const logo = center.logoHash ? logoUrl(center.logoHash, center.id) : null;
  const showPassword = (name: string, value?: string) => { if (value) setPassword({ name, password: value }); };

  return <main className="mx-auto w-full max-w-6xl px-4 py-5 sm:px-6 lg:py-8">
    {back}
    <div className="mt-1 flex flex-wrap items-center gap-3">
      <LogoTile src={logo} size={52} label={center.code} />
      <div className="min-w-0 flex-1 basis-48">
        <h2 className="truncate text-2xl font-bold tracking-tight">{center.name}{!center.active && <span className="ml-2 align-middle text-sm font-normal text-slate-500">Closed</span>}</h2>
        <p className="text-sm text-slate-600">{[center.code, center.city, center.phone].filter(Boolean).join(" · ")}</p>
      </div>
      {detail.canManageManagers && <div className="flex w-full flex-wrap gap-2 sm:w-auto">
        <Button variant="outline" className="h-11 rounded-xl" onClick={() => setSheet("edit")}><Pencil />Edit</Button>
        <Button variant="outline" className="h-11 rounded-xl" onClick={() => setSheet("logo")}><ImageUp />Logo</Button>
        <Button variant="outline" className="h-11 rounded-xl" onClick={() => setSheet("categories")}><ListChecks />Categories <span className="text-slate-500">{detail.categories.filter(c => c.active).length}</span></Button>
        <Button variant="outline" aria-label={`Delete ${center.name}`} className="h-11 rounded-xl text-rose-700 hover:bg-rose-50" onClick={() => setSheet("delete")}><Trash2 /><span className="sm:hidden lg:inline">Delete</span></Button>
      </div>}
    </div>
    {detail.canManageManagers && !detail.categories.some(c => c.active) && <p className="mt-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">This center has no categories, so staff can&apos;t record sales here yet. Add some under Categories.</p>}

    <div role="tablist" aria-label="Center sections" className="mt-4 inline-flex max-w-full overflow-x-auto rounded-xl bg-slate-100 p-1">
      {([["team", "Staff and tiers"], ["theme", "Theme"], ...(detail.canManageManagers ? [["meta", "Meta Ads"]] as const : [])] as const).map(([key, label]) =>
        <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)}
          className={cn("h-10 shrink-0 rounded-lg px-4 text-sm font-medium whitespace-nowrap text-slate-600", tab === key && "bg-surface text-brand-text shadow-sm")}>{label}</button>)}
    </div>
    {tab === "theme" ? <div className="mt-5"><ThemePicker key={center.theme} centerId={center.id} centerName={center.name} saved={center.theme} logo={logo} onSaved={() => void reload()} /></div> :
    tab === "meta" && detail.canManageManagers ? <div className="mt-5"><CenterMeta centerId={center.id} centerName={center.name} /></div> :
    <div className="mt-5 grid items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <Tiers key={detail.tiers.map(t => `${t.id}:${t.label}:${t.minValue}`).join("|")} detail={detail} onSaved={reload} />
      <section aria-labelledby="staff-title" className="rounded-2xl border bg-surface p-4 sm:p-5">
        <div className="flex items-center justify-between gap-3">
          <div><h3 id="staff-title" className="text-lg font-bold">Staff</h3><p className="text-sm text-slate-600">{working.length ? `${working.length} ${working.length === 1 ? "person" : "people"}` : "Nobody yet"}</p></div>
          <Button variant="outline" className="h-11 rounded-xl" onClick={() => setSheet("add")}><UserPlus />Add person</Button>
        </div>
        {!working.some(s => s.role === "manager") && <p className="mt-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">This center has no manager yet.{detail.canManageManagers ? " Add one: they set the value tiers and add the sales staff." : ""}</p>}
        <ul className="mt-3 divide-y">
          {working.map(person => <li key={person.id}>
            <button type="button" onClick={() => setSheet(person)} className="flex min-h-14 w-full items-center gap-3 rounded-lg px-1 py-2 text-left hover:bg-brand-softer">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-brand-soft text-sm font-semibold text-brand-text" aria-hidden>{person.name.split(/\s+/).map(w => w[0]).slice(0, 2).join("").toUpperCase()}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{person.name}{person.me && <span className="text-slate-500"> (you)</span>}</span>
                <span className="block truncate text-sm text-slate-500">{person.email}</span>
              </span>
              <span className="flex shrink-0 flex-col items-end gap-1">
                <span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold", person.role === "manager" ? "bg-brand-soft text-brand-text" : "bg-slate-100 text-slate-700")}>{roleNames[person.role]}</span>
                {person.mustChangePassword && <span className="text-xs text-amber-800">Not signed in yet</span>}
              </span>
            </button>
          </li>)}
        </ul>
        {inactive.length > 0 && <div className="mt-4 border-t pt-3">
          <h4 className="text-sm font-semibold text-slate-700">Inactive ({inactive.length})</h4>
          <p className="text-xs text-slate-500">Can&apos;t sign in. Their enquiries and sales keep their name.</p>
          <ul className="mt-2 divide-y">{inactive.map(person => <li key={person.id}>
            <button type="button" onClick={() => setSheet(person)} className="flex min-h-12 w-full items-center gap-3 rounded-lg px-1 py-2 text-left hover:bg-brand-softer">
              <span className="min-w-0 flex-1"><span className="block truncate font-medium text-slate-600">{person.name}</span>
                <span className="block truncate text-sm text-slate-500">{roleNames[person.role]}{person.deactivatedAt && ` · since ${new Date(person.deactivatedAt).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" })}`}</span></span>
              <span className="shrink-0 text-sm font-medium text-brand-text">Reactivate</span>
            </button></li>)}</ul>
        </div>}
      </section>
    </div>}

    {sheet === "edit" && <CenterSheet center={center} onClose={() => { setSheet(null); void reload(); }} />}
    {sheet === "logo" && <CenterLogoSheet centerId={center.id} centerName={center.name} current={logo} onClose={() => { setSheet(null); void reload(); }} />}
    {sheet === "categories" && <CategoriesSheet centerId={center.id} centerName={center.name} categories={detail.categories} onClose={() => { setSheet(null); void reload(); }} />}
    {sheet === "delete" && <DeleteSheet kind="center" id={center.id} name={center.name} onClose={() => setSheet(null)} onDeleted={() => router.push("/setup")}
      consequence={`Its ${working.length} staff lose access to it (anyone with no other center is signed out), its Meta lists are emptied and it's unlinked from its ad account.`} />}
    {sheet === "add" && <AddPerson detail={detail} onClose={() => setSheet(null)} onAdded={(name, value) => { setSheet(null); void reload(); showPassword(name, value); }} />}
    {sheet && typeof sheet === "object" && <PersonSheet person={sheet} detail={detail} onClose={() => setSheet(null)} onDone={(value) => { const name = sheet.name; setSheet(null); void reload(); showPassword(name, value); }} />}
    {password && <PasswordSheet {...password} onClose={() => setPassword(null)} />}
  </main>;
}

type MetaList = NonNullable<CenterDetail["meta"]["lists"]>[number];
const ago = (iso?: string | null) => {
  if (!iso) return "";
  const minutes = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  return minutes < 2 ? "just now" : minutes < 90 ? `${minutes} min ago` : minutes < 36 * 60 ? `${Math.round(minutes / 60)} h ago` : `${Math.round(minutes / 1440)} days ago`;
};

/**
 * Design option C: the amounts that decide each tier, with how many of this center's buyers (last 12 months) each holds
 * as you type, and, for administrators, a switch per tier that keeps it as a customer list in Meta, plus one
 * value-based list (every buyer with their spend) for Meta's value-based lookalikes.
 */
function Tiers({ detail, onSaved }: { detail: CenterDetail; onSaved: () => Promise<void> }) {
  const initial = detail.tiers.length ? detail.tiers.map(t => ({ id: t.id, label: t.label, min: String(t.minValue) })) : [{ id: "", label: "High value", min: "" }, { id: "", label: "Mid", min: "" }, { id: "", label: "Regular", min: "0" }];
  const [rows, setRows] = useState(initial);
  const [busy, setBusy] = useState(false); const [problem, setProblem] = useState("");
  const { spends, lists, ready } = detail.meta;
  const admin = Boolean(lists);
  const update = (index: number, change: Partial<(typeof rows)[number]>) => { setRows(rows.map((r, i) => i === index ? { ...r, ...change } : r)); setProblem(""); };
  const sorted = rows.filter(row => row.min.trim()).map(row => ({ label: row.label.trim(), min: toRupees(row.min) }))
    .filter(row => row.label && !notWholeRupees(row.min)).sort((a, b) => b.min - a.min);
  const buyers = spends.reduce((n, [, count]) => n + count, 0);
  /** Buyers whose spend falls in a tier starting at `min`, given the amounts as typed now. */
  const countFor = (min: number) => {
    const next = sorted.filter(t => t.min > min).at(-1)?.min ?? Infinity;
    return spends.reduce((n, [spend, count]) => spend >= min && spend < next ? n + count : n, 0);
  };
  const changed = JSON.stringify(rows.map(r => [r.id, r.label.trim(), toRupees(r.min)])) !== JSON.stringify(detail.tiers.map(t => [t.id, t.label, t.minValue]));
  const listFor = (tierId: string) => lists?.find(l => l.kind === "TIER" && l.tierId === tierId);
  const valueList = lists?.find(l => l.kind === "VALUE");

  // Sized to its own panel (a container query), not the screen: on a laptop the panel is narrow, so the tier name gets
  // its own line until the panel is wide enough for name and amount side by side.
  return <section aria-labelledby="tiers-title" className="@container rounded-2xl border bg-surface p-4 sm:p-5">
    <h3 id="tiers-title" className="text-lg font-bold">Value tiers</h3>
    <p className="text-sm text-slate-600">Type where each tier starts. A customer is in the highest tier their spend here over the last 12 months reaches. {buyers ? `${buyers.toLocaleString("en-IN")} people bought here in that time.` : "Nobody has bought here in the last 12 months yet."}</p>
    <ul className="mt-3 divide-y">
      {rows.map((row, index) => {
        const min = row.min.trim() ? toRupees(row.min) : NaN;
        const people = notWholeRupees(min) ? null : countFor(min);
        const list = row.id ? listFor(row.id) : undefined;
        return <li key={row.id || `new-${index}`} className="py-2.5">
          <div className="grid grid-cols-[minmax(0,1fr)_3.5rem_auto] items-center gap-2 @md:grid-cols-[minmax(0,1fr)_minmax(0,7.5rem)_3.5rem_auto]">
            <Input value={row.label} maxLength={30} aria-label={`Tier ${index + 1} name`} placeholder="High value" onChange={e => update(index, { label: e.target.value })} className={cn(field, "col-span-3 @md:col-span-1")} />
            <div className="relative"><span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-slate-500">≥ ₹</span>
              <Input inputMode="numeric" value={row.min} aria-label={`Tier ${index + 1} starts at, in rupees`} placeholder="5000" onChange={e => update(index, { min: e.target.value })} className={cn(field, "pl-10")} /></div>
            <span className={cn("text-right text-sm font-semibold tabular-nums", people !== null && people < metaMinimumPeople ? "text-amber-800" : "text-slate-700")} aria-label={people === null ? "" : `${people} people`}>{people ?? "–"}</span>
            <button type="button" aria-label={`Remove tier ${row.label || index + 1}`} disabled={rows.length === 1} onClick={() => setRows(rows.filter((_, i) => i !== index))} className="flex size-11 items-center justify-center rounded-lg text-slate-500 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-30"><Trash2 className="size-4" aria-hidden /></button>
          </div>
          {admin && <MetaSwitch label={`Send ${row.label || "this tier"} to Meta`} centerId={detail.center.id} kind="TIER" tierId={row.id} list={list} ready={Boolean(ready)} blocked={!row.id || changed ? "Save the tiers first" : undefined} onDone={onSaved} />}
        </li>;
      })}
    </ul>
    <div className="mt-1 flex flex-wrap items-center gap-x-4">
      {rows.length < 10 && <Button variant="ghost" className="h-11 rounded-xl text-brand-text" onClick={() => setRows([...rows, { id: "", label: "", min: "" }])}><Plus />Add tier</Button>}
      <span className="text-xs text-slate-500">Numbers on the right: people in each tier now. Meta needs at least {metaMinimumPeople} in a list to show ads to it.</span>
    </div>
    {sorted.length > 0 && <p className="mt-2 text-sm text-slate-600">{tierRanges(sorted)}</p>}
    {problem && <p role="alert" className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">{problem}</p>}
    <Button disabled={busy || !changed} className="mt-3 h-11 w-full rounded-xl text-[15px] font-semibold sm:w-auto" onClick={async () => {
      const tiers = rows.map(row => ({ ...(row.id ? { id: row.id } : {}), label: row.label.trim(), minValue: row.min.trim() ? toRupees(row.min) : NaN }));
      if (tiers.some(t => !t.label)) { setProblem("Give every tier a name."); return; }
      if (tiers.some(t => notWholeRupees(t.minValue))) { setProblem("Enter each starting amount in whole rupees, like 5000."); return; }
      if (!tiers.some(t => t.minValue === 0)) { setProblem("One tier must start at ₹0, so every customer has a tier."); return; }
      setBusy(true);
      try { await orgSave({ action: "tiers", centerId: detail.center.id, tiers }); toast.success(admin && lists?.some(l => l.enabled) ? "Saved. Meta lists update tonight, or use Send now." : "Value tiers saved"); await onSaved(); }
      catch (e) { setProblem(errorText(e)); } finally { setBusy(false); }
    }}>{busy ? "Saving…" : changed ? "Save tiers" : "Saved"}</Button>

    {admin && <div className="mt-5 border-t pt-4">
      <h4 className="font-bold">Value-based list</h4>
      <p className="text-sm text-slate-600">Everyone who bought here in the last 12 months, each with their spend, so Meta can find new people like your best customers (a value-based lookalike). {buyers.toLocaleString("en-IN")} people.</p>
      <MetaSwitch label="Send the value-based list to Meta" centerId={detail.center.id} kind="VALUE" list={valueList} ready={Boolean(ready)} onDone={onSaved} />
      {!ready && <p className="mt-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">Meta isn&apos;t connected for this center yet. Link an ad account and save its key in the Meta Ads tab above to send these lists.</p>}
      {ready && lists?.some(l => l.enabled) && <SendNow centerId={detail.center.id} onDone={onSaved} />}
    </div>}
    {!admin && <p className="mt-4 text-sm text-slate-500">An administrator sends these tiers to Meta as customer lists.</p>}
  </section>;
}

/** On or off for one Meta list, with how it last went. */
function MetaSwitch({ label, centerId, kind, tierId, list, ready, blocked, onDone }: { label: string; centerId: string; kind: "TIER" | "VALUE"; tierId?: string; list?: MetaList; ready: boolean; blocked?: string; onDone: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const on = Boolean(list?.enabled);
  const status = blocked ? blocked : !list || (!on && !list.sent) ? "Not sent to Meta"
    : list.failed ? `Couldn't send: ${list.note ?? "Meta refused"}`
    : on ? `In Meta · ${list.sent.toLocaleString("en-IN")} people${list.sent < metaMinimumPeople ? " (too few for ads yet)" : ""} · updated ${ago(list.syncedAt)}`
    : "Switched off · being emptied in Meta";
  return <div className="mt-1.5 flex items-center justify-between gap-3">
    <span className={cn("min-w-0 text-xs", list?.failed ? "text-rose-700" : on && list && list.sent < metaMinimumPeople ? "text-amber-800" : "text-slate-500")}>{status}</span>
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={busy || Boolean(blocked) || (!on && !ready)} onClick={async () => {
      setBusy(true);
      try { await orgSave({ action: "meta_list", centerId, kind, ...(tierId ? { tierId } : {}), on: !on }); toast.success(on ? "Switched off" : "Sent to Meta"); await onDone(); }
      catch (e) { toast.error(errorText(e)); } finally { setBusy(false); }
    }} className="flex h-11 w-14 shrink-0 items-center justify-center disabled:opacity-40 focus-visible:outline-none focus-visible:[&>span]:ring-2 focus-visible:[&>span]:ring-brand/40">
      <span className={cn("relative h-7 w-12 rounded-full transition-colors", on ? "bg-brand" : "bg-slate-300")}>
        <span className={cn("absolute top-1 size-5 rounded-full bg-white shadow transition-all", on ? "left-6" : "left-1")} /></span>
    </button>
  </div>;
}

function SendNow({ centerId, onDone }: { centerId: string; onDone: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  return <Button variant="outline" disabled={busy} className="mt-3 h-11 rounded-xl" onClick={async () => {
    setBusy(true);
    try { await orgSave({ action: "meta_sync", centerId }); toast.success("Meta lists updated"); await onDone(); }
    catch (e) { toast.error(errorText(e)); } finally { setBusy(false); }
  }}><RefreshCw className={cn(busy && "animate-spin")} />{busy ? "Sending…" : "Send now"}</Button>;
}

const toRupees = (text: string) => Number(text.replace(/[,\s₹]/g, ""));
const notWholeRupees = (value: number) => !Number.isInteger(value) || value < 0;
/** "High value: ₹5,000 and above · Regular: below ₹5,000", highest first. */
function tierRanges(tiers: Array<{ label: string; min: number }>) {
  if (tiers.length === 1) return `Everyone from ${rupees(tiers[0].min)}: ${tiers[0].label}`;
  return tiers.map((t, i) => i === 0 ? `${t.label}: ${rupees(t.min)} and above`
    : t.min === 0 ? `${t.label}: below ${rupees(tiers[i - 1].min)}`
    : `${t.label}: ${rupees(t.min)} to ${rupees(tiers[i - 1].min - 1)}`).join(" · ");
}

function AddPerson({ detail, onClose, onAdded }: { detail: CenterDetail; onClose: () => void; onAdded: (name: string, password?: string) => void }) {
  const [v, setV] = useState({ name: "", email: "", phone: "", role: (detail.canManageManagers && !detail.staff.some(s => s.role === "manager") ? "manager" : "sales") as "manager" | "sales" });
  const [busy, setBusy] = useState(false); const [problem, setProblem] = useState("");
  const set = (key: "name" | "email" | "phone") => (event: React.ChangeEvent<HTMLInputElement>) => { setV({ ...v, [key]: event.target.value }); setProblem(""); };
  return <Sheet title={`Add to ${detail.center.name}`} onClose={onClose}>
    <form className="space-y-4" onSubmit={async event => {
      event.preventDefault(); setBusy(true);
      try {
        const result = await orgSave({ action: "staff_add", centerId: detail.center.id, ...v });
        toast.success(`${v.name.trim()} added`); onAdded(v.name.trim(), result.password);
      } catch (e) { setProblem(errorText(e)); } finally { setBusy(false); }
    }}>
      <label className="grid gap-1.5 text-sm font-medium">Name<Input required autoFocus maxLength={80} value={v.name} onChange={set("name")} placeholder="Ravi Kumar" className={field} /></label>
      <label className="grid gap-1.5 text-sm font-medium">E-mail <span className="text-xs font-normal text-slate-500">They sign in with it, and sign-in codes go there</span>
        <Input required type="email" autoComplete="off" maxLength={120} value={v.email} onChange={set("email")} placeholder="ravi@arex.in" className={field} /></label>
      <label className="grid gap-1.5 text-sm font-medium">Phone <span className="text-xs font-normal text-slate-500">Optional</span><Input type="tel" inputMode="tel" maxLength={20} value={v.phone} onChange={set("phone")} placeholder="98765 43210" className={field} /></label>
      {detail.canManageManagers && <fieldset><legend className="mb-1.5 text-sm font-medium">Role</legend>
        <div className="grid grid-cols-2 gap-2">{(["manager", "sales"] as const).map(role => <button key={role} type="button" aria-pressed={v.role === role} onClick={() => setV({ ...v, role })}
          className={cn("h-11 rounded-xl border text-sm font-medium", v.role === role ? "border-brand bg-brand text-white" : "hover:bg-brand-softer")}>{roleNames[role]}</button>)}</div>
      </fieldset>}
      <p className="text-sm text-slate-600">Someone who already works at another of your centers is added here too, with the same sign-in.</p>
      {problem && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">{problem}</p>}
      <Button type="submit" disabled={busy} className="h-11 w-full rounded-xl text-[15px] font-semibold">{busy ? "Adding…" : `Add ${roleNames[v.role].toLowerCase()}`}</Button>
    </form>
  </Sheet>;
}

function PersonSheet({ person, detail, onClose, onDone }: { person: Person; detail: CenterDetail; onClose: () => void; onDone: (password?: string) => void }) {
  const [busy, setBusy] = useState(false); const [problem, setProblem] = useState("");
  const allowed = !person.me && (detail.canManageManagers || person.role === "sales");
  const act = async (change: Record<string, unknown> & { action: string }, done: string) => {
    setBusy(true);
    try { const result = await orgSave({ centerId: detail.center.id, userId: person.id, ...change }); toast.success(done); onDone(result.password); }
    catch (e) { setProblem(errorText(e)); } finally { setBusy(false); }
  };
  return <Sheet title={person.name} onClose={onClose}>
    <div className="space-y-4">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
        <dt className="text-slate-500">Role</dt><dd>{roleNames[person.role]}</dd>
        <dt className="text-slate-500">E-mail</dt><dd className="break-all">{person.email}</dd>
        {person.phone && <><dt className="text-slate-500">Phone</dt><dd>{person.phone}</dd></>}
        <dt className="text-slate-500">Last sign-in</dt><dd>{person.lastSignInAt ? new Date(person.lastSignInAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "Never"}</dd>
      </dl>
      {!person.active && <p className="rounded-xl bg-slate-100 p-3 text-sm text-slate-700">Deactivated: can&apos;t sign in.</p>}
      {!allowed && <p className="text-sm text-slate-600">{person.me ? "This is you. Ask an administrator to change your role or access." : "Only an administrator can change a manager."}</p>}
      {problem && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">{problem}</p>}
      {allowed && !person.active && <Button disabled={busy} className="h-11 justify-start rounded-xl" onClick={() => void act({ action: "staff_active", active: true }, `${person.name} reactivated`)}>
        <UserCheck />Reactivate (new temporary password)</Button>}
      {allowed && person.active && <div className="grid gap-2">
        {detail.canManageManagers && <Button variant="outline" disabled={busy} className="h-11 justify-start rounded-xl" onClick={() => void act({ action: "staff_role", role: person.role === "manager" ? "sales" : "manager" }, "Role changed")}>
          {person.role === "manager" ? "Make sales staff" : "Make manager"}</Button>}
        <Button variant="outline" disabled={busy} className="h-11 justify-start rounded-xl" onClick={() => { if (window.confirm(`Give ${person.name} a new temporary password? They'll be signed out everywhere and must choose a new one.`)) void act({ action: "staff_reset" }, "Password reset"); }}>
          <KeyRound />Reset password</Button>
        <Button variant="outline" disabled={busy} className="h-11 justify-start rounded-xl text-rose-700" onClick={() => { if (window.confirm(`Remove ${person.name} from ${detail.center.name}? If they work at no other center, they can no longer sign in.`)) void act({ action: "staff_remove" }, `${person.name} removed`); }}>
          <UserMinus />Remove from this center</Button>
        <Button variant="outline" disabled={busy} className="h-11 justify-start rounded-xl border-rose-200 bg-rose-50 font-semibold text-rose-700 hover:bg-rose-100" onClick={() => { if (window.confirm(`Deactivate ${person.name}? They're signed out everywhere at once and can't sign in, at any center, until reactivated. Their enquiries and sales keep their name.`)) void act({ action: "staff_active", active: false }, `${person.name} deactivated`); }}>
          <UserX />Deactivate: sign out and block</Button>
      </div>}
    </div>
  </Sheet>;
}

/** A temporary password, shown once. The person must choose their own at first sign-in. */
function PasswordSheet({ name, password, onClose }: { name: string; password: string; onClose: () => void }) {
  return <Sheet title="Temporary password" onClose={onClose}>
    <div className="space-y-4">
      <p className="text-sm text-slate-700">Give this to {name} in person or by phone. It&apos;s shown only now. They&apos;ll choose their own password when they first sign in.</p>
      <div className="flex items-center gap-2 rounded-xl border bg-slate-50 p-3">
        <code className="flex-1 font-mono text-lg tracking-wider select-all">{password}</code>
        <Button variant="outline" className="h-11 rounded-xl" onClick={() => void navigator.clipboard.writeText(password).then(() => toast.success("Copied"), () => toast.error("Couldn't copy. Select it instead."))}><Copy />Copy</Button>
      </div>
      <Button className="h-11 w-full rounded-xl text-[15px] font-semibold" onClick={onClose}>Done</Button>
    </div>
  </Sheet>;
}
