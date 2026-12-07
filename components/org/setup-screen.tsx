"use client";
import { useState } from "react";
import Link from "next/link";
import { Building2, ChevronRight, Megaphone, Pencil, Plus, RotateCcw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { LogoTile } from "@/components/brand-logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet } from "@/components/ui/sheet";
import { DeleteSheet, Problem } from "@/components/org/center-parts";
import { SetupWizard } from "@/components/org/setup-wizard";
import { errorText, field, logoUrl, orgSave, useOrg, type CenterSummary, type Institution, type Org } from "@/components/org/shared";
import { cn } from "@/lib/utils";

type Open = { kind: "create" } | { kind: "details" | "add" | "delete"; institution: Institution } | null;

/**
 * Institutions Setup. Administrators (who belong to no institution) see every institution with its centers, and
 * "Create institution" at the top right, which runs the whole setup (wizard, design option A). Each institution has its
 * details, "Add center" (the same wizard from the center step) and Delete. A center opens its own page: logo,
 * categories, staff, value tiers and (administrators) its Meta Ads connection. Deleted ones wait 30 days in
 * Recently deleted. Managers see only the centers they manage, with what each still needs.
 * Phone: one column. Tablet: two centers a row. Laptop: three.
 */
export function SetupScreen() {
  const org = useOrg();
  const [open, setOpen] = useState<Open>(null);
  if (!org) return <main className="mx-auto w-full max-w-6xl px-4 py-5 sm:px-6 lg:py-8"><div className="space-y-3">{Array.from({ length: 4 }, (_, i) => <div key={i} className="h-24 animate-pulse rounded-2xl bg-slate-100" />)}</div></main>;
  if (!org.me.admin && !org.me.manages) return <p className="px-4 py-8 text-center text-slate-600 sm:px-6">Institutions Setup is for administrators and center managers.</p>;

  const centersOf = (id: string) => org.centers.filter(c => c.institutionId === id && c.role !== "sales");
  const total = org.centers.filter(c => c.role !== "sales").length;
  const close = () => setOpen(null);

  return <main className="mx-auto w-full max-w-6xl px-4 py-5 sm:px-6 lg:py-8">
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <h2 className="text-xl font-bold tracking-tight sm:text-2xl">{org.me.admin ? "Institutions Setup" : "Your centers"}</h2>
        <p className="mt-0.5 text-sm text-slate-600">{org.me.admin
          ? `${org.institutions.length} ${org.institutions.length === 1 ? "institution" : "institutions"} · ${total} ${total === 1 ? "center" : "centers"}`
          : "Set each center's value tiers and add its sales staff."}</p>
      </div>
      {org.me.admin && <Button aria-label="Create institution" className="h-11 shrink-0 rounded-xl px-4 text-[15px] font-semibold" onClick={() => setOpen({ kind: "create" })}><Plus /><span className="sm:hidden">Create</span><span className="hidden sm:inline">Create institution</span></Button>}
    </div>

    {org.me.admin && !org.institutions.length && <div className="mt-6 rounded-2xl border border-dashed p-8 text-center">
      <Building2 className="mx-auto mb-2 size-7 text-slate-400" aria-hidden />
      <p className="font-semibold">Create your first institution</p>
      <p className="mt-1 text-sm text-slate-600">You&apos;ll set up its first center (logo and categories) and that center&apos;s manager in the same go.</p>
    </div>}

    <div className="mt-5 space-y-5">
      {org.institutions.map(inst => {
        const list = centersOf(inst.id);
        return <section key={inst.id} aria-labelledby={`inst-${inst.id}`} className="rounded-2xl border bg-surface p-4 sm:p-5">
          <div className="flex flex-wrap items-center gap-3">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-sm font-bold text-brand-text" aria-hidden>{(inst.shortName || inst.name).slice(0, 2).toUpperCase()}</span>
            <div className="min-w-0 flex-1 basis-56">
              <h3 id={`inst-${inst.id}`} className="truncate text-lg font-bold">{inst.name}</h3>
              <p className="text-sm text-slate-500">{list.length} {list.length === 1 ? "center" : "centers"}{inst.phone && ` · ${inst.phone}`}</p>
            </div>
            {org.me.admin && <div className="flex w-full flex-wrap gap-2 sm:w-auto">
              <Button variant="outline" className="h-10 rounded-xl" onClick={() => setOpen({ kind: "details", institution: inst })}><Pencil />Details</Button>
              <Button variant="outline" className="h-10 rounded-xl" onClick={() => setOpen({ kind: "add", institution: inst })}><Plus />Add center</Button>
              <Button variant="outline" aria-label={`Delete ${inst.name}`} className="h-10 rounded-xl text-rose-700 hover:bg-rose-50" onClick={() => setOpen({ kind: "delete", institution: inst })}><Trash2 /><span className="sm:hidden lg:inline">Delete</span></Button>
            </div>}
          </div>
          {!list.length ? <p className="mt-4 rounded-xl border border-dashed p-4 text-center text-sm text-slate-600">{org.me.admin ? "No centers. Add one: it gets its own logo, categories and manager." : "No centers here."}</p>
          : <ul className="mt-4 grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">{list.map(c => <CenterRow key={c.id} center={c} org={org} />)}</ul>}
        </section>;
      })}
    </div>

    {org.deleted && (org.deleted.institutions.length > 0 || org.deleted.centers.length > 0) && <RecentlyDeleted deleted={org.deleted} />}

    {open?.kind === "create" && <SetupWizard org={org} onClose={close} />}
    {open?.kind === "add" && <SetupWizard org={org} institution={open.institution} onClose={close} />}
    {open?.kind === "details" && <InstitutionSheet institution={open.institution} onClose={close} />}
    {open?.kind === "delete" && <DeleteSheet kind="institution" id={open.institution.id} name={open.institution.name} onClose={close} onDeleted={close}
      consequence={`All ${centersOf(open.institution.id).length} of its centers are deleted with it: their staff lose access (anyone with no other center is signed out) and their Meta lists are emptied.`} />}
  </main>;
}

function CenterRow({ center: c, org }: { center: CenterSummary; org: Org }) {
  const admin = org.me.admin;
  const cats = org.categories.filter(k => k.centerId === c.id && k.active).length;
  const needs = c.active !== false ? [
    !c.managers && "No manager",
    admin && !cats && "No categories",
    !c.tiers && "Tiers needed",
    !admin && (c.staff ?? 0) <= (c.managers ?? 0) && "Add sales staff",
  ].filter(Boolean) as string[] : [];
  return <li>
    <Link href={`/setup/centers/${c.id}`} className={cn("flex min-h-16 items-center gap-3 rounded-2xl border bg-surface px-4 py-3 hover:bg-brand-softer", c.active === false && "opacity-70")}>
      <LogoTile src={c.logoHash ? logoUrl(c.logoHash, c.id) : null} label={c.code} />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold">{c.name}{c.active === false && <span className="ml-1.5 text-xs font-normal text-slate-500">Closed</span>}</span>
        <span className="block truncate text-sm text-slate-500">{[c.city, `${c.staff ?? 0} staff`, admin && `${cats} ${cats === 1 ? "category" : "categories"}`].filter(Boolean).join(" · ")}</span>
        {(needs.length > 0 || admin) && <span className="mt-1 flex flex-wrap gap-1">
          {needs.map(n => <span key={n} className="whitespace-nowrap rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900">{n}</span>)}
          {admin && c.active !== false && <span className={cn("inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium", c.metaStore ? "bg-emerald-50 text-emerald-800" : "bg-slate-100 text-slate-600")}>
            <Megaphone className="size-3" aria-hidden />{c.metaStore ? "Meta linked" : "Meta not linked"}</span>}
        </span>}
      </span>
      <ChevronRight className="size-5 shrink-0 text-slate-400" aria-hidden />
    </Link>
  </li>;
}

/** Administrators: deleted in the last 30 days, with Restore. A restored center comes back closed. */
function RecentlyDeleted({ deleted }: { deleted: NonNullable<Org["deleted"]> }) {
  const [busy, setBusy] = useState("");
  const [today] = useState(() => Date.now());
  const left = (iso: string) => Math.max(0, deleted.days - Math.floor((today - Date.parse(iso)) / 86_400_000));
  const restore = async (kind: "center" | "institution", id: string, name: string) => {
    setBusy(id);
    try { await orgSave({ action: "restore", kind, id }); toast.success(`${name} restored. It's closed: open it from its page when ready.`); }
    catch (e) { toast.error(errorText(e)); } finally { setBusy(""); }
  };
  const items = [
    ...deleted.institutions.map(i => ({ kind: "institution" as const, id: i.id, name: i.name, note: "Institution, with its centers", at: i.deletedAt })),
    ...deleted.centers.map(c => ({ kind: "center" as const, id: c.id, name: c.name, note: `Center of ${c.institution}`, at: c.deletedAt })),
  ];
  return <section aria-labelledby="deleted-title" className="mt-8">
    <h3 id="deleted-title" className="text-lg font-bold">Recently deleted</h3>
    <p className="text-sm text-slate-600">Restore within {deleted.days} days. After that they&apos;re gone for good (past sales stay in reports).</p>
    <ul className="mt-3 grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">{items.map(item => <li key={item.id} className="flex items-center gap-3 rounded-2xl border bg-slate-50 px-4 py-3">
      <span className="min-w-0 flex-1"><span className="block truncate font-semibold text-slate-700">{item.name}</span>
        <span className="block truncate text-sm text-slate-500">{item.note} · gone for good in {left(item.at)} {left(item.at) === 1 ? "day" : "days"}</span></span>
      <Button variant="outline" disabled={busy === item.id} className="h-10 shrink-0 rounded-xl" onClick={() => void restore(item.kind, item.id, item.name)}><RotateCcw />Restore</Button>
    </li>)}</ul>
  </section>;
}

function InstitutionSheet({ institution: i, onClose }: { institution: Institution; onClose: () => void }) {
  const [v, setV] = useState({ name: i.name, shortName: i.shortName, phone: i.phone ?? "", email: i.email ?? "", address: i.address ?? "", gstNo: i.gstNo ?? "" });
  const [busy, setBusy] = useState(false); const [problem, setProblem] = useState("");
  const set = (key: keyof typeof v) => (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => { setV({ ...v, [key]: event.target.value }); setProblem(""); };
  return <Sheet title="Institution details" onClose={onClose}>
    <form className="space-y-4" onSubmit={async event => {
      event.preventDefault(); setBusy(true);
      try { await orgSave({ action: "institution", id: i.id, ...v }); toast.success("Saved"); onClose(); } catch (e) { setProblem(errorText(e)); } finally { setBusy(false); }
    }}>
      <label className="grid gap-1.5 text-sm font-medium">Name<Input required autoFocus maxLength={80} value={v.name} onChange={set("name")} placeholder="AREX Kids" className={field} /></label>
      <label className="grid gap-1.5 text-sm font-medium">Short name <span className="text-xs font-normal text-slate-500">Optional, shown where space is tight</span><Input maxLength={30} value={v.shortName} onChange={set("shortName")} placeholder="AREX" className={field} /></label>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="grid gap-1.5 text-sm font-medium">Phone<Input type="tel" inputMode="tel" maxLength={20} value={v.phone} onChange={set("phone")} placeholder="98765 43210" className={field} /></label>
        <label className="grid gap-1.5 text-sm font-medium">E-mail<Input type="email" maxLength={120} value={v.email} onChange={set("email")} placeholder="hello@arex.in" className={field} /></label>
      </div>
      <label className="grid gap-1.5 text-sm font-medium">Address<textarea maxLength={300} rows={3} value={v.address} onChange={set("address")} className="rounded-md border border-input px-3 py-2 text-base sm:text-sm" /></label>
      <label className="grid gap-1.5 text-sm font-medium">GST number <span className="text-xs font-normal text-slate-500">Optional</span><Input maxLength={20} value={v.gstNo} onChange={set("gstNo")} placeholder="32ABCDE1234F1Z5" className={cn(field, "uppercase")} /></label>
      <Problem text={problem} />
      <Button type="submit" disabled={busy} className="h-11 w-full rounded-xl text-[15px] font-semibold">{busy ? "Saving…" : "Save"}</Button>
    </form>
  </Sheet>;
}
