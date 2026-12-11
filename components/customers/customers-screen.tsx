"use client";
import { PhoneField } from "@/components/ui/phone-field";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { FileUp, Search, UserPlus, Users } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet } from "@/components/ui/sheet";
import { ContactButtons } from "@/components/enquiries/contact-buttons";
import { cleanPhone, enquiryNo, showPhone } from "@/components/enquiries/shared";
import { categoriesOf, errorText, field, rupees, useOrg, type Org } from "@/components/org/shared";
import {
  day, downloadTemplate, loadCustomer, loadCustomers, postCustomers, readSheet, readUploadRows, shortRupees, todayIst,
  type CustomerDetail, type CustomerList, type CustomerRow, type UploadRow,
} from "@/components/customers/shared";
import { ActiveChips, ChoiceChips, FilterGroup, FiltersButton, type ActiveFilter } from "@/components/filters";
import { cn } from "@/lib/utils";
import { DateField } from "@/components/ui/date-field";

const centerKey = "arex-customers-center";
const sources = { ENQUIRY: "From enquiry", WALK_IN: "Walk-in", UPLOAD: "Uploaded" } as const;

/**
 * Design option B: one center at a time (tiers belong to a center), customers grouped by value tier with each tier's
 * count and total, highest spend first, 50 at a time. Phones: one column; laptops: wide rows with spend, buys and date.
 */
export function CustomersScreen() {
  const org = useOrg();
  if (!org) return <main className="mx-auto w-full max-w-6xl px-4 py-5 sm:px-6"><div className="space-y-3">{Array.from({ length: 6 }, (_, i) => <div key={i} className="h-16 animate-pulse rounded-2xl bg-slate-100" />)}</div></main>;
  const centers = org.centers.filter(c => c.active !== false);
  if (!centers.length) return <main className="mx-auto w-full max-w-xl px-4 py-12 text-center sm:px-6">
    <Users className="mx-auto size-8 text-slate-400" aria-hidden />
    <h2 className="mt-3 text-xl font-bold">No centers yet</h2>
    <p className="mt-1 text-sm text-slate-600">{org.me.admin ? "Add your centers in Institutions Setup first. Customers are kept per center." : "Ask an administrator to add you to a center."}</p>
    {org.me.admin && <Link href="/setup" className="mt-4 inline-flex h-11 items-center rounded-xl bg-brand px-5 text-sm font-semibold text-white">Open Institutions Setup</Link>}
  </main>;
  return <Customers org={org} centers={centers} />;
}

function Customers({ org, centers }: { org: Org; centers: Org["centers"] }) {
  const [centerId, setCenterId] = useState(() => {
    const saved = typeof window === "undefined" ? null : window.localStorage.getItem(centerKey);
    return centers.some(c => c.id === saved) ? saved! : centers[0].id;
  });
  const center = centers.find(c => c.id === centerId) ?? centers[0];
  const [tier, setTier] = useState(""); const [category, setCategory] = useState(""); const [q, setQ] = useState(""); const [search, setSearch] = useState("");
  const [list, setList] = useState<CustomerList | null>(null); const [error, setError] = useState("");
  const [loadingMore, setLoadingMore] = useState(false);
  const [sheet, setSheet] = useState<"add" | "upload" | CustomerRow | null>(null);
  const [version, setVersion] = useState(0);
  const names = useMemo(() => new Map(org.categories.map(c => [c.id, c.name])), [org.categories]);
  const centerCategories = categoriesOf(org, center.id);
  const activeCategories = centerCategories.filter(c => c.active);
  const manages = center.role === "admin" || center.role === "manager";

  useEffect(() => { const timer = window.setTimeout(() => setSearch(q.trim()), 300); return () => window.clearTimeout(timer); }, [q]);
  useEffect(() => {
    let live = true;
    loadCustomers({ center: center.id, tier, category, q: search }).then(next => { if (live) { setList(next); setError(""); } }, e => { if (live) setError(errorText(e, "Couldn't load customers.")); });
    return () => { live = false; };
  }, [center.id, tier, category, search, version]);
  const reload = useCallback(() => setVersion(v => v + 1), []);
  const pick = (id: string) => { setCenterId(id); setTier(""); setCategory(""); setList(null); window.localStorage.setItem(centerKey, id); };

  const more = async () => {
    if (!list) return;
    setLoadingMore(true);
    try { const next = await loadCustomers({ center: center.id, tier, category, q: search, offset: list.rows.length }); setList({ ...next, rows: [...list.rows, ...next.rows] }); }
    catch (e) { toast.error(errorText(e, "Couldn't load more.")); } finally { setLoadingMore(false); }
  };

  // Tier and category sit behind the Filters button; a chip under the search shows each that's on.
  const active: ActiveFilter[] = [
    tier ? { key: "tier", label: list?.tiers.find(t => t.id === tier)?.label ?? "One tier", onClear: () => setTier("") } : null,
    category ? { key: "category", label: names.get(category) ?? "One category", onClear: () => setCategory("") } : null,
  ].filter((x): x is ActiveFilter => Boolean(x));
  const tierName = (id: string | null) => list?.tiers.find(t => t.id === id)?.label ?? "No tier";
  const summaryFor = (id: string | null) => list?.summary.find(s => s.tier === id);
  const total = list?.summary.reduce((n, s) => n + s.count, 0) ?? 0;
  const groups: Array<{ tier: string | null; rows: CustomerRow[] }> = [];
  for (const row of list?.rows ?? []) { const last = groups.at(-1); if (last && last.tier === row.tier) last.rows.push(row); else groups.push({ tier: row.tier, rows: [row] }); }

  return <main className="mx-auto w-full max-w-6xl px-4 py-5 sm:px-6 lg:py-8">
    <div className="flex flex-wrap items-center gap-2">
      {centers.length > 1 ? <label className="min-w-0 flex-1 sm:flex-none"><span className="sr-only">Center</span>
        <select value={center.id} onChange={e => pick(e.target.value)} className="h-11 w-full rounded-xl border border-input bg-surface px-3 text-base font-semibold sm:w-56 sm:text-sm">
          {centers.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        : <h2 className="min-w-0 flex-1 truncate text-xl font-bold sm:flex-none">{center.name}</h2>}
      <div className="ml-auto flex gap-2">
        <Button variant="outline" className="h-11 rounded-xl" onClick={() => setSheet("add")}><UserPlus />Add<span className="hidden sm:inline"> customer</span></Button>
        {manages && <Button variant="outline" className="h-11 rounded-xl" onClick={() => setSheet("upload")}><FileUp />Upload</Button>}
      </div>
    </div>

    <div className="mt-3 flex gap-2">
      <label className="relative min-w-0 flex-1"><span className="sr-only">Search by name or phone</span>
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" aria-hidden />
        <Input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Search name or phone" className={cn(field, "pl-9")} /></label>
      <FiltersButton active={active} onClearAll={() => { setTier(""); setCategory(""); }}>
        {list && list.tiers.length > 0 && <FilterGroup label="Value tier">
          <ChoiceChips value={tier} onChange={setTier} options={[{ id: "", label: "All", count: total }, ...list.tiers.map(t => ({ id: t.id, label: t.label, count: summaryFor(t.id)?.count ?? 0 }))]
            .map(chip => [chip.id, <>{chip.label} <span className={tier === chip.id ? "text-white/80" : "text-slate-500"}>{chip.count}</span></>])} />
        </FilterGroup>}
        <FilterGroup label="Category"><select aria-label="Category" value={category} onChange={e => setCategory(e.target.value)} className="h-11 w-full rounded-xl border border-input bg-surface px-3 text-base sm:text-sm">
          <option value="">All categories</option>{centerCategories.map(c => <option key={c.id} value={c.id}>{c.name}{c.active ? "" : " (hidden)"}</option>)}</select></FilterGroup>
      </FiltersButton>
    </div>
    <ActiveChips active={active} className="mt-2" />
    {list && !list.tiers.length && <p className="mt-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">This center has no value tiers yet, so customers aren&apos;t grouped.{manages ? <> <Link href={`/setup/centers/${center.id}`} className="font-semibold underline">Set them up</Link></> : " Its manager sets them."}</p>}

    {error && <p role="alert" className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
    {!list && !error && <div className="mt-4 space-y-2">{Array.from({ length: 6 }, (_, i) => <div key={i} className="h-16 animate-pulse rounded-2xl bg-slate-100" />)}</div>}
    {list && !list.rows.length && <div className="mt-6 rounded-2xl border border-dashed p-8 text-center text-sm text-slate-600">
      {search || category || tier ? "Nobody matches. Try another search or filter." : center.role === "sales" ? "Customers you sell to at this center show here." : "Customers show here when an enquiry is marked sold, when you add a walk-in, or when you upload a file."}</div>}

    {groups.map((group, index) => <section key={`${group.tier}-${index}`} className="mt-5" aria-label={tierName(group.tier)}>
      <h3 className="flex flex-wrap items-baseline gap-x-2 border-b pb-2 text-base font-bold">{tierName(group.tier)}
        <span className="text-sm font-normal text-slate-500">{summaryFor(group.tier)?.count ?? group.rows.length} customers · {rupees(Number(summaryFor(group.tier)?.total ?? 0))} in the last 12 months</span></h3>
      <ul className="divide-y">
        {group.rows.map(row => <li key={row.id}>
          <button type="button" onClick={() => setSheet(row)} className="grid w-full grid-cols-[2.5rem_minmax(0,1fr)_auto] items-center gap-3 rounded-lg px-1 py-3 text-left hover:bg-brand-softer lg:grid-cols-[2.5rem_minmax(0,1.3fr)_minmax(0,1fr)_6rem_7rem_7rem]">
            <span className="flex size-10 items-center justify-center rounded-full bg-brand-soft text-sm font-semibold text-brand-text" aria-hidden>{(row.name || "?").split(/\s+/).map(w => w[0]).slice(0, 2).join("").toUpperCase()}</span>
            <span className="min-w-0"><span className="block truncate font-medium">{row.name || "No name"}</span>
              <span className="block truncate text-sm text-slate-500">{showPhone(row.phone)}<span className="lg:hidden">{row.cats?.length ? ` · ${row.cats.map(c => names.get(c) ?? "?").join(", ")}` : ""}</span></span></span>
            <span className="hidden truncate text-sm text-slate-600 lg:block">{row.cats?.map(c => names.get(c) ?? "?").join(", ")}</span>
            <span className="hidden text-sm text-slate-600 lg:block">{row.buys} {row.buys === 1 ? "buy" : "buys"}</span>
            <span className="hidden text-sm text-slate-600 lg:block">{day(row.last)}</span>
            <span className="text-right"><span className="block font-semibold tabular-nums">{rupees(Number(row.spend))}</span><span className="block text-xs text-slate-500 lg:hidden">{row.buys} {row.buys === 1 ? "buy" : "buys"} · {day(row.last)}</span></span>
          </button>
        </li>)}
      </ul>
    </section>)}
    {list?.more && <div className="mt-4 text-center"><Button variant="outline" disabled={loadingMore} className="h-11 rounded-xl" onClick={() => void more()}>{loadingMore ? "Loading…" : "Show more"}</Button></div>}

    {sheet === "add" && <AddCustomer center={center} categories={activeCategories} onClose={() => setSheet(null)} onSaved={() => { setSheet(null); reload(); }} />}
    {sheet === "upload" && <Upload center={center} categories={activeCategories} onClose={() => setSheet(null)} onDone={() => reload()} />}
    {sheet && typeof sheet === "object" && <CustomerSheet centerId={center.id} row={sheet} tierName={tierName(sheet.tier)} names={names} onClose={() => setSheet(null)} />}
  </main>;
}

/** Category tiles, several at once. Shared with the Sold step. */
export function CategoryTiles({ categories, chosen, onChange }: { categories: Array<{ id: string; name: string }>; chosen: string[]; onChange: (ids: string[]) => void }) {
  return <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
    {categories.map(c => { const on = chosen.includes(c.id); return <button key={c.id} type="button" aria-pressed={on} onClick={() => onChange(on ? chosen.filter(id => id !== c.id) : [...chosen, c.id])}
      className={cn("min-h-12 rounded-xl border px-3 py-2 text-sm font-medium break-words", on ? "border-brand bg-brand text-white" : "bg-surface hover:bg-brand-softer")}>{c.name}</button>; })}
  </div>;
}

function AddCustomer({ center, categories, onClose, onSaved }: { center: Org["centers"][number]; categories: Org["categories"]; onClose: () => void; onSaved: () => void }) {
  const [v, setV] = useState({ name: "", phone: "", amount: "", date: todayIst() });
  const [country, setCountry] = useState(center.country ?? "IN");
  const [chosen, setChosen] = useState<string[]>([]);
  const [busy, setBusy] = useState(false); const [problem, setProblem] = useState("");
  const set = (key: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement>) => { setV({ ...v, [key]: e.target.value }); setProblem(""); };
  return <Sheet title={`Add customer · ${center.name}`} onClose={onClose} className="sm:max-w-lg">
    <form className="space-y-4" onSubmit={async event => {
      event.preventDefault();
      const phone = cleanPhone(v.phone, country); const value = Number(v.amount.replace(/[,\s₹]/g, ""));
      if (!phone) { setProblem(country === "IN" ? "Enter a 10-digit mobile number." : "Enter the full phone number."); return; }
      if (!chosen.length) { setProblem("Choose what they bought."); return; }
      if (!Number.isInteger(value) || value <= 0) { setProblem("Enter the amount in whole rupees, like 2450."); return; }
      setBusy(true);
      try { await postCustomers({ action: "walk_in", centerId: center.id, name: v.name.trim(), phone, categories: chosen, value, date: v.date }); toast.success("Customer added"); onSaved(); }
      catch (e) { setProblem(errorText(e)); } finally { setBusy(false); }
    }}>
      <div className="grid gap-1.5 text-sm font-medium"><span id="customer-phone">Phone</span>
        <PhoneField aria-labelledby="customer-phone" required autoFocus country={country} pinned={center.country} onCountry={iso => { setCountry(iso); setProblem(""); }}
          value={v.phone} onChange={phone => { setV({ ...v, phone }); setProblem(""); }} /></div>
      <label className="grid gap-1.5 text-sm font-medium">Name <span className="text-xs font-normal text-slate-500">Optional</span><Input maxLength={80} value={v.name} onChange={set("name")} placeholder="Priya Nair" className={field} /></label>
      <fieldset><legend className="mb-1.5 text-sm font-medium">What did they buy?</legend>
        {categories.length ? <CategoryTiles categories={categories} chosen={chosen} onChange={ids => { setChosen(ids); setProblem(""); }} /> : <p className="text-sm text-amber-800">No categories yet. An administrator adds them in Setup.</p>}</fieldset>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="grid gap-1.5 text-sm font-medium">Amount (₹)<Input inputMode="numeric" required value={v.amount} onChange={set("amount")} placeholder="2450" className={field} /></label>
        <label className="grid gap-1.5 text-sm font-medium">Date<DateField required hint="Pick a date" max={todayIst()} value={v.date} onChange={set("date")} /></label>
      </div>
      {problem && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">{problem}</p>}
      <Button type="submit" disabled={busy || !categories.length} className="h-11 w-full rounded-xl text-[15px] font-semibold">{busy ? "Adding…" : "Add customer"}</Button>
    </form>
  </Sheet>;
}

function Upload({ center, categories, onClose, onDone }: { center: Org["centers"][number]; categories: Org["categories"]; onClose: () => void; onDone: () => void }) {
  const [rows, setRows] = useState<UploadRow[] | null>(null);
  const [file, setFile] = useState("");
  const [problem, setProblem] = useState("");
  const [progress, setProgress] = useState<{ sent: number; added: number; skipped: number } | null>(null);
  const [done, setDone] = useState(false);
  const bad = rows?.filter(r => r.problem) ?? []; const good = rows?.filter(r => !r.problem) ?? [];
  const busy = Boolean(progress && !done);

  const send = async () => {
    let added = 0, skipped = 0;
    setProgress({ sent: 0, added, skipped });
    for (let i = 0; i < good.length; i += 500) {
      const batch = good.slice(i, i + 500);
      try {
        const result = await postCustomers<{ added: number; skipped: number }>({ action: "upload", centerId: center.id, rows: batch.map(r => ({ name: r.name, phone: r.phone, categories: r.categories, value: r.value, date: r.date })) });
        added += result.added; skipped += result.skipped; setProgress({ sent: i + batch.length, added, skipped });
      } catch (e) { setProblem(`${errorText(e)} ${i ? `The first ${i} rows were saved.` : "Nothing was saved."}`); setProgress(null); return; }
    }
    setDone(true); onDone();
  };

  return <Sheet title={`Upload customers · ${center.name}`} onClose={() => { if (!busy) onClose(); }} className="sm:max-w-2xl">
    <div className="space-y-4">
      {!rows && <>
        <p className="text-sm text-slate-600">An Excel (.xlsx) or CSV file with columns <b>name</b>, <b>phone</b>, <b>category</b>, <b>amount</b> and <b>date</b>. Several categories go in one cell, separated by commas. Up to 5,000 rows. The file is read on this device; only the checked rows are sent.</p>
        <div className="flex flex-wrap gap-2">
          <label className="flex h-11 flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl bg-brand px-4 text-sm font-semibold text-white focus-within:ring-2 focus-within:ring-brand/40">
            <FileUp className="size-4" aria-hidden />Choose file
            <input type="file" accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="sr-only" onChange={async e => {
              const chosen = e.target.files?.[0]; e.target.value = "";
              if (!chosen) return;
              setProblem("");
              try {
                if (chosen.size > 5 * 1024 * 1024) throw new Error("This file is larger than 5 MB. Split it into smaller files.");
                const read = readUploadRows(await readSheet(chosen), categories, undefined, center.country);
                if (read.missing.length) throw new Error(`The first row needs these column names: ${read.missing.join(", ")}.`);
                if (!read.rows.length) throw new Error("There are no rows under the column names.");
                if (read.rows.length > 5000) throw new Error("This file has more than 5,000 rows. Split it into smaller files.");
                setFile(chosen.name); setRows(read.rows);
              } catch (err) { setProblem(errorText(err, "This file couldn't be read.")); }
            }} />
          </label>
          <Button variant="outline" className="h-11 rounded-xl" onClick={() => downloadTemplate(categories)}>Download template</Button>
        </div>
      </>}

      {rows && !done && <>
        <p className="text-sm"><b>{file}</b>: {good.length} {good.length === 1 ? "row" : "rows"} ready{bad.length ? <>, <span className="text-rose-700">{bad.length} with problems (left out)</span></> : ""}.</p>
        {bad.length > 0 && <div className="max-h-48 overflow-y-auto rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900">
          <ul className="space-y-1">{bad.slice(0, 100).map(r => <li key={r.line}>Row {r.line}: {r.problem}</li>)}</ul>
          {bad.length > 100 && <p className="mt-1">…and {bad.length - 100} more.</p>}</div>}
        {good.length > 0 && <div className="max-h-64 overflow-auto rounded-xl border">
          <table className="w-full min-w-[32rem] text-sm"><thead className="sticky top-0 bg-slate-50 text-left text-slate-600"><tr><th className="px-3 py-2 font-medium">Name</th><th className="px-3 py-2 font-medium">Phone</th><th className="px-3 py-2 font-medium">Bought</th><th className="px-3 py-2 text-right font-medium">Amount</th><th className="px-3 py-2 font-medium">Date</th></tr></thead>
            <tbody className="divide-y">{good.slice(0, 50).map(r => <tr key={r.line}><td className="px-3 py-2">{r.name || "—"}</td><td className="px-3 py-2 whitespace-nowrap">{showPhone(r.phone)}</td><td className="px-3 py-2">{r.categories.join(", ")}</td><td className="px-3 py-2 text-right tabular-nums">{rupees(r.value)}</td><td className="px-3 py-2 whitespace-nowrap">{day(r.date)}</td></tr>)}</tbody></table>
          {good.length > 50 && <p className="border-t px-3 py-2 text-sm text-slate-500">Showing the first 50 of {good.length}.</p>}
        </div>}
        {progress && <div role="status" className="text-sm text-slate-600">Saving… {progress.sent} of {good.length}
          <div className="mt-1 h-1.5 rounded-full bg-slate-100"><div className="h-1.5 rounded-full bg-brand transition-all" style={{ width: `${(progress.sent / good.length) * 100}%` }} /></div></div>}
        {problem && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">{problem}</p>}
        <div className="flex flex-wrap gap-2">
          <Button disabled={busy || !good.length} className="h-11 flex-1 rounded-xl text-[15px] font-semibold" onClick={() => void send()}>{busy ? "Saving…" : `Add ${good.length} ${good.length === 1 ? "purchase" : "purchases"}`}</Button>
          <Button variant="outline" disabled={busy} className="h-11 rounded-xl" onClick={() => { setRows(null); setProblem(""); }}>Choose another file</Button>
        </div>
      </>}

      {done && progress && <>
        <p className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900">{progress.added} {progress.added === 1 ? "purchase" : "purchases"} added.{progress.skipped ? ` ${progress.skipped} were already uploaded before, so they were skipped.` : ""}{bad.length ? ` ${bad.length} rows with problems were left out.` : ""}</p>
        <Button className="h-11 w-full rounded-xl text-[15px] font-semibold" onClick={onClose}>Done</Button>
      </>}
      {!rows && problem && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">{problem}</p>}
    </div>
  </Sheet>;
}

function CustomerSheet({ centerId, row, tierName, names, onClose }: { centerId: string; row: CustomerRow; tierName: string; names: Map<string, string>; onClose: () => void }) {
  const [detail, setDetail] = useState<CustomerDetail | null>(null); const [error, setError] = useState("");
  useEffect(() => { let live = true; loadCustomer(centerId, row.id).then(d => { if (live) setDetail(d); }, e => { if (live) setError(errorText(e, "Couldn't load.")); }); return () => { live = false; }; }, [centerId, row.id]);
  return <Sheet title={row.name || "Customer"} onClose={onClose} className="sm:max-w-lg">
    <div className="space-y-4">
      <p className="text-sm text-slate-600">{showPhone(row.phone)}</p>
      <ContactButtons phone={row.phone} size="sm" />
      {detail && <MetaOutSwitch centerId={centerId} customerId={row.id} detail={detail} onChange={flags => setDetail({ ...detail, ...flags })} />}
      <dl className="grid grid-cols-3 gap-2 text-center">
        <div className="rounded-xl bg-brand-softer p-3"><dt className="text-xs text-slate-600">Tier</dt><dd className="mt-0.5 truncate font-semibold">{tierName}</dd></div>
        <div className="rounded-xl bg-brand-softer p-3"><dt className="text-xs text-slate-600">12 months</dt><dd className="mt-0.5 font-semibold tabular-nums">{shortRupees(Number(row.spend))}</dd></div>
        <div className="rounded-xl bg-brand-softer p-3"><dt className="text-xs text-slate-600">All time</dt><dd className="mt-0.5 font-semibold tabular-nums">{shortRupees(Number(row.lifetime))}</dd></div>
      </dl>
      <section aria-labelledby="purchases-title"><h3 id="purchases-title" className="text-base font-bold">Purchases here</h3>
        {error && <p role="alert" className="mt-2 text-sm text-rose-800">{error}</p>}
        {!detail && !error && <div className="mt-2 h-24 animate-pulse rounded-xl bg-slate-100" />}
        {detail && <ul className="mt-1 divide-y">{detail.purchases.map(p => <li key={p.id} className="flex items-start justify-between gap-3 py-2.5">
          <span className="min-w-0"><span className="block font-medium">{p.categories.map(c => names.get(c) ?? "?").join(", ")}</span>
            <span className="block text-sm text-slate-500">{day(p.bought_at)} · {p.enquiry_no ? enquiryNo(p.enquiry_no) : sources[p.source]}{p.sold_by ? ` · ${p.sold_by}` : ""}</span></span>
          <span className="shrink-0 font-semibold tabular-nums">{rupees(Number(p.value))}</span></li>)}</ul>}
      </section>
    </div>
  </Sheet>;
}

/** "Keep out of Meta Ads" for one customer: never sent to Meta, in any list or result, while it is on. */
function MetaOutSwitch({ centerId, customerId, detail, onChange }: { centerId: string; customerId: string; detail: CustomerDetail; onChange: (flags: { metaOut: boolean; dnc: boolean }) => void }) {
  const [busy, setBusy] = useState(false);
  const on = detail.metaOut;
  return <div className="flex items-center justify-between gap-3 rounded-xl border px-3 py-2">
    <span className="min-w-0">
      <span className="block text-sm font-medium">Keep out of Meta Ads</span>
      <span className="block text-xs text-slate-500">{on ? "Never sent to Meta, in any list or result." : detail.dnc ? "Marked do-not-contact on an enquiry, so already left out of Meta." : "Their number is sent to Meta scrambled, never by name."}</span>
    </span>
    <button type="button" role="switch" aria-checked={on} aria-label="Keep out of Meta Ads" disabled={busy} onClick={async () => {
      setBusy(true);
      try { onChange(await postCustomers<{ metaOut: boolean; dnc: boolean }>({ action: "meta_out", centerId, customerId, on: !on })); toast.success(on ? "Can be sent to Meta again" : "Kept out of Meta Ads"); }
      catch (e) { toast.error(errorText(e)); } finally { setBusy(false); }
    }} className="flex h-11 w-14 shrink-0 items-center justify-center disabled:opacity-40 focus-visible:outline-none focus-visible:[&>span]:ring-2 focus-visible:[&>span]:ring-brand/40">
      <span className={cn("relative h-7 w-12 rounded-full transition-colors", on ? "bg-brand" : "bg-slate-300")}><span className={cn("absolute top-1 size-5 rounded-full bg-white shadow transition-all", on ? "left-6" : "left-1")} /></span>
    </button>
  </div>;
}
