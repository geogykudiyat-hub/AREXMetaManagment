"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { CircleAlert, CircleCheck, CircleHelp, Link2, ShieldCheck, Unlink } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MetaError, metaGet, metaPost, when, type Store } from "@/components/meta-ads/shared";
import { cn } from "@/lib/utils";

type Settings = { store: Store | null; accounts: Array<{ id: string; name: string; ad_account_id: string | null; centers: string[] }>; secretReady: boolean; standIn: boolean };
type Line = { label: string; state: "ok" | "bad" | "unknown"; text: string };
const fieldClass = "h-11 text-base sm:text-sm";

/**
 * Institutions Setup → a center → Meta Ads (administrators only). The center is linked to an ad account (its own, or
 * one it shares with other centers), then set up in three numbered parts: the Meta connection, switching sending on
 * (which also keeps the audiences made in Meta Ads → Audience up to date) and the tax on ad spend. On a laptop the connection sits beside the other two.
 */
export function CenterMeta({ centerId, centerName }: { centerId: string; centerName: string }) {
  const [data, setData] = useState<Settings | null>(null);
  const [error, setError] = useState("");
  const reload = useCallback(() => metaGet<Settings>("settings", { center: centerId }).then(next => { setData(next); setError(""); }, e => setError(e instanceof Error ? e.message : "Couldn't load.")), [centerId]);
  useEffect(() => { void reload(); }, [reload]);

  if (error) return <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</p>;
  if (!data) return <div className="grid gap-4 lg:grid-cols-2"><div className="h-72 animate-pulse rounded-2xl bg-slate-100" /><div className="h-72 animate-pulse rounded-2xl bg-slate-100" /></div>;
  if (!data.store) return <LinkAccount centerId={centerId} centerName={centerName} accounts={data.accounts} onDone={reload} />;
  const store = data.store;
  const shared = data.accounts.find(a => a.id === store.store_id)?.centers.filter(n => n !== centerName) ?? [];

  return <div className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-surface p-4">
      <div className="min-w-0">
        <p className="text-sm text-slate-500">Ad account</p>
        <p className="truncate font-bold">{store.name}{store.ad_account_id && <span className="ml-2 text-sm font-normal text-slate-500">{store.ad_account_id}</span>}</p>
        <p className="text-sm text-slate-600">{shared.length ? `Shared with ${shared.join(", ")}. Changes here apply to ${shared.length === 1 ? "both centers" : "all of them"}.` : "Used by this center only."}</p>
      </div>
      <Button variant="outline" className="h-11 rounded-xl" onClick={async () => {
        if (!window.confirm(`Unlink ${centerName} from ${store.name}? Its sales stop going to this ad account. Nothing in Meta is deleted.`)) return;
        try { await metaPost({ action: "unlink", centerId }); toast.success("Unlinked"); await reload(); } catch (e) { toast.error(e instanceof Error ? e.message : "Couldn't unlink."); }
      }}><Unlink />Change ad account</Button>
    </div>
    <p className="flex items-start gap-2 rounded-xl bg-brand-softer p-3 text-sm text-brand-text"><ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden />Names and order details are never sent. Meta gets a scrambled phone number, the country, the time and the amount of each advert sale.</p>
    {data.standIn && <p className="rounded-xl bg-violet-50 p-3 text-sm text-violet-900">Development: calls go to the stand-in Meta (META_GRAPH_URL), not to Meta.</p>}
    {!data.secretReady && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">The server can&apos;t store Meta keys yet. Add META_ADS_SECRET (32 characters or more) in Vercel → Project → Settings → Environment Variables, then redeploy.</p>}
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <Connection key={`${store.store_id}:${store.ad_account_id}:${store.offline_key_saved_at}`} centerId={centerId} store={store} onSaved={reload} />
      <div className="space-y-4">
        <SwitchOn centerId={centerId} store={store} onSaved={reload} />
        <Tax key={`${store.store_id}:${store.margin_percent}:${store.tax_percent}:${store.tax_included}:${store.tax_from_invoice}`} centerId={centerId} store={store} onSaved={reload} />
      </div>
    </div>
  </div>;
}

function LinkAccount({ centerId, centerName, accounts, onDone }: { centerId: string; centerName: string; accounts: Settings["accounts"]; onDone: () => Promise<void> }) {
  const [mode, setMode] = useState<"own" | "share">("own");
  const [name, setName] = useState(`${centerName} ad account`);
  const [storeId, setStoreId] = useState(accounts[0]?.id ?? "");
  const [busy, setBusy] = useState(false);
  return <section className="mx-auto max-w-xl rounded-2xl border bg-surface p-4 sm:p-5">
    <h3 className="text-lg font-bold">Link {centerName} to a Meta ad account</h3>
    <p className="mt-1 text-sm text-slate-600">Advert sales from this center are sent to the ad account you choose. Several centers can share one.</p>
    <fieldset className="mt-4 space-y-2">
      <legend className="sr-only">Which ad account</legend>
      <label className={cn("flex min-h-14 cursor-pointer items-start gap-3 rounded-xl border p-3", mode === "own" && "border-brand bg-brand-softer")}>
        <input type="radio" name="mode" className="mt-1 size-5 accent-[var(--brand)]" checked={mode === "own"} onChange={() => setMode("own")} />
        <span className="min-w-0 flex-1"><span className="block font-medium">Its own ad account</span>
          {mode === "own" && <Input value={name} maxLength={80} onChange={e => setName(e.target.value)} aria-label="Name for this ad account" className={cn(fieldClass, "mt-2")} />}</span>
      </label>
      <label className={cn("flex min-h-14 items-start gap-3 rounded-xl border p-3", accounts.length ? "cursor-pointer" : "opacity-60", mode === "share" && "border-brand bg-brand-softer")}>
        <input type="radio" name="mode" disabled={!accounts.length} className="mt-1 size-5 accent-[var(--brand)]" checked={mode === "share"} onChange={() => setMode("share")} />
        <span className="min-w-0 flex-1"><span className="block font-medium">Share another center&apos;s ad account</span>
          {!accounts.length && <span className="block text-sm text-slate-500">No ad accounts yet.</span>}
          {mode === "share" && <select value={storeId} onChange={e => setStoreId(e.target.value)} aria-label="Ad account to share" className="mt-2 h-11 w-full rounded-md border border-input bg-surface px-3 text-base sm:text-sm">
            {accounts.map(a => <option key={a.id} value={a.id}>{a.name}{a.centers.length ? ` (${a.centers.join(", ")})` : ""}</option>)}
          </select>}</span>
      </label>
    </fieldset>
    <Button disabled={busy} className="mt-4 h-11 w-full rounded-xl text-[15px] font-semibold sm:w-auto" onClick={async () => {
      setBusy(true);
      try { await metaPost({ action: "link", centerId, ...(mode === "share" ? { storeId } : { name }) }); toast.success("Linked"); await onDone(); }
      catch (e) { toast.error(e instanceof Error ? e.message : "Couldn't link."); } finally { setBusy(false); }
    }}><Link2 />{busy ? "Linking…" : "Link ad account"}</Button>
  </section>;
}

function Part({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return <section className="rounded-2xl border bg-surface p-4 sm:p-5">
    <h3 className="flex items-center gap-2 text-lg font-bold"><span className="flex size-7 items-center justify-center rounded-full bg-brand text-sm text-white" aria-hidden>{n}</span>{title}</h3>
    <div className="mt-3">{children}</div>
  </section>;
}
const Help = ({ children }: { children: React.ReactNode }) => <span className="text-xs font-normal text-slate-500">{children}</span>;
const FieldError = ({ text }: { text?: string }) => text ? <span role="alert" className="text-sm font-normal text-rose-700">{text}</span> : null;

function Connection({ centerId, store, onSaved }: { centerId: string; store: Store; onSaved: () => Promise<void> }) {
  const [v, setV] = useState({ name: store.name, ad_account_id: store.ad_account_id ?? "", offline_dataset_id: store.offline_dataset_id ?? "", key: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<"" | "save" | "check" | "test">("");
  const [lines, setLines] = useState<Line[] | null>(null);
  const [code, setCode] = useState("");
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement>) => { setV({ ...v, [k]: e.target.value }); setErrors({}); };
  const fail = (e: unknown) => { if (e instanceof MetaError && e.field) setErrors({ [e.field]: e.message }); else toast.error(e instanceof Error ? e.message : "Couldn't save."); };
  return <Part n={1} title="Meta connection">
    <form className="space-y-4" onSubmit={async e => {
      e.preventDefault(); setBusy("save");
      try { await metaPost({ action: "connection", centerId, ...v, key: v.key || undefined }); toast.success("Saved"); await onSaved(); } catch (err) { fail(err); } finally { setBusy(""); }
    }}>
      <label className="grid gap-1.5 text-sm font-medium">Name<Input required maxLength={80} value={v.name} onChange={set("name")} className={fieldClass} /><FieldError text={errors.name} /></label>
      <label className="grid gap-1.5 text-sm font-medium">Ad account ID <Help>Ads Manager → top left, under the account name</Help>
        <Input required inputMode="numeric" maxLength={40} value={v.ad_account_id} onChange={set("ad_account_id")} placeholder="act_1234567890" className={fieldClass} /><FieldError text={errors.ad_account_id} /></label>
      <label className="grid gap-1.5 text-sm font-medium">Dataset ID <Help>Events Manager → Connect data → the dataset → its ID. Use a new ordinary dataset: old offline event sets no longer receive events.</Help>
        <Input required inputMode="numeric" maxLength={40} value={v.offline_dataset_id} onChange={set("offline_dataset_id")} placeholder="1234567890" className={fieldClass} /><FieldError text={errors.offline_dataset_id} /></label>
      <label className="grid gap-1.5 text-sm font-medium">Key <Help>A system user&apos;s key with ads_management, ads_read and business_management. {store.key_saved ? `Saved ${when(store.offline_key_saved_at)}; leave blank to keep it.` : ""}</Help>
        <Input type="password" autoComplete="off" spellCheck={false} maxLength={1000} value={v.key} onChange={set("key")} placeholder={store.key_saved ? "•••••••• saved" : "EAAB…"} className={fieldClass} /><FieldError text={errors.key} /></label>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={Boolean(busy)} className="h-11 rounded-xl text-[15px] font-semibold">{busy === "save" ? "Saving…" : "Save"}</Button>
        <Button type="button" variant="outline" disabled={Boolean(busy) || !store.key_saved} className="h-11 rounded-xl" onClick={async () => {
          setBusy("check"); setLines(null);
          try { const r = await metaPost<{ result: { lines: Line[] } }>({ action: "check", centerId }); setLines(r.result.lines); } catch (err) { fail(err); } finally { setBusy(""); }
        }}>{busy === "check" ? "Checking…" : "Check connection"}</Button>
        {store.key_saved && <Button type="button" variant="ghost" disabled={Boolean(busy)} className="h-11 rounded-xl text-rose-700" onClick={async () => {
          if (!window.confirm("Forget the saved key? Sending and audiences stop until a new key is saved.")) return;
          try { await metaPost({ action: "forget_key", centerId }); toast.success("Key forgotten"); await onSaved(); } catch (err) { fail(err); }
        }}>Forget key</Button>}
      </div>
    </form>
    {lines && <ul className="mt-4 divide-y rounded-xl border" aria-label="Connection check">
      {lines.map(l => <li key={l.label} className="flex items-start gap-3 p-3">
        {l.state === "ok" ? <CircleCheck className="mt-0.5 size-5 shrink-0 text-emerald-600" aria-label="Fine" /> : l.state === "bad" ? <CircleAlert className="mt-0.5 size-5 shrink-0 text-rose-600" aria-label="Problem" /> : <CircleHelp className="mt-0.5 size-5 shrink-0 text-slate-400" aria-label="Unknown" />}
        <span className="min-w-0 text-sm"><span className="block font-medium">{l.label}</span><span className="block break-words text-slate-600">{l.text}</span></span>
      </li>)}
    </ul>}
    <div className="mt-4 border-t pt-4">
      <p className="text-sm font-medium">Send a test event <Help>Events Manager → Test events → copy the test code. Meta never counts it.</Help></p>
      <div className="mt-2 flex gap-2">
        <Input value={code} maxLength={40} onChange={e => setCode(e.target.value)} placeholder="TEST12345" aria-label="Test code" className={cn(fieldClass, "flex-1")} />
        <Button variant="outline" disabled={Boolean(busy) || !store.key_saved || !code.trim()} className="h-11 rounded-xl" onClick={async () => {
          setBusy("test");
          try { await metaPost({ action: "test", centerId, code }); toast.success("Test event sent. Look for it in Events Manager → Test events."); } catch (err) { fail(err); } finally { setBusy(""); }
        }}>{busy === "test" ? "Sending…" : "Send test event"}</Button>
      </div>
    </div>
  </Part>;
}

function Toggle({ on, label, disabled, onChange }: { on: boolean; label: string; disabled?: boolean; onChange: (on: boolean) => void }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)}
    className="flex h-11 w-14 shrink-0 items-center justify-center disabled:opacity-40 focus-visible:outline-none focus-visible:[&>span]:ring-2 focus-visible:[&>span]:ring-brand/40">
    <span className={cn("relative h-7 w-12 rounded-full transition-colors", on ? "bg-brand" : "bg-slate-300")}><span className={cn("absolute top-1 size-5 rounded-full bg-white shadow transition-all", on ? "left-6" : "left-1")} /></span>
  </button>;
}

function SwitchOn({ centerId, store, onSaved }: { centerId: string; store: Store; onSaved: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const ready = Boolean(store.ad_account_id && store.offline_dataset_id && store.key_saved);
  return <Part n={2} title="Switch on">
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="font-medium">Send results to Meta</p>
        <p className="text-sm text-slate-600">{!ready ? "Save the ad account, dataset and key first." : store.send_enabled ? `On since ${when(store.enabled_at)}. Each advert sale is sent as a Purchase, and the audiences switched on in Meta Ads → Audience are kept up to date.` : "Off: nothing goes to Meta, neither advert sales nor audiences. Sales made while it is off are never sent later."}</p>
      </div>
      <Toggle on={store.send_enabled} label="Send results to Meta" disabled={busy || (!ready && !store.send_enabled)} onChange={async on => {
        setBusy(true);
        try { await metaPost({ action: "send", centerId, on }); toast.success(on ? "Sending is on" : "Sending is off"); await onSaved(); } catch (e) { toast.error(e instanceof Error ? e.message : "Couldn't change it."); } finally { setBusy(false); }
      }} />
    </div>
    <p className="mt-2 text-xs text-slate-500">A sale counts as an advert sale when the enquiry&apos;s source is Ad and it is marked won. Each is labelled First order or Repeat order. Audiences are made in <Link href="/meta-ads/audience" className="font-medium text-brand-text underline">Meta Ads → Audience</Link>.</p>
  </Part>;
}

/** The tax added to ad spend in By Advert, and the profit margin behind its break-even ROAS. Meta's own rate is known only from monthly invoices. */
function Tax({ centerId, store, onSaved }: { centerId: string; store: Store; onSaved: () => Promise<void> }) {
  const [percent, setPercent] = useState(String(store.tax_percent));
  const [included, setIncluded] = useState(store.tax_included);
  const [fromInvoice, setFromInvoice] = useState(store.tax_from_invoice);
  const [margin, setMargin] = useState(store.margin_percent === null ? "" : String(store.margin_percent));
  const [error, setError] = useState(""); const [marginError, setMarginError] = useState("");
  const [busy, setBusy] = useState(false);
  return <Part n={3} title="Tax and profit margin">
    <form className="space-y-4" onSubmit={async e => {
      e.preventDefault();
      const rate = Number(percent);
      if (!percent.trim() || !(rate >= 0 && rate <= 50)) { setError("Enter a rate from 0 to 50."); return; }
      const profit = margin.trim() ? Number(margin) : null;
      if (profit !== null && !(profit >= 1 && profit <= 100)) { setMarginError("Enter a margin from 1 to 100, or leave it empty."); return; }
      setBusy(true);
      try { await metaPost({ action: "advert_tax", centerId, percent: rate, included, fromInvoice, margin: profit }); toast.success("Saved"); await onSaved(); } catch (err) { toast.error(err instanceof Error ? err.message : "Couldn't save."); } finally { setBusy(false); }
    }}>
      <label className="grid gap-1.5 text-sm font-medium">GST rate, % <Help>By Advert splits ad spend into spend, GST and total. Applies to every center on this ad account.</Help>
        <Input inputMode="decimal" maxLength={5} value={percent} onChange={e => { setPercent(e.target.value); setError(""); }} className={cn(fieldClass, "max-w-32")} /><FieldError text={error} /></label>
      <label className="flex min-h-11 cursor-pointer items-start gap-3 text-sm"><input type="checkbox" checked={included} onChange={e => setIncluded(e.target.checked)} className="mt-0.5 size-5 accent-[var(--brand)]" />
        <span><span className="block font-medium">Meta&apos;s spend already includes GST</span><Help>Compare one Meta invoice with the amount spent in Ads Manager for the same dates. Tick this if they match with the tax in.</Help></span></label>
      <label className="flex min-h-11 cursor-pointer items-start gap-3 text-sm"><input type="checkbox" checked={fromInvoice} onChange={e => setFromInvoice(e.target.checked)} className="mt-0.5 size-5 accent-[var(--brand)]" />
        <span><span className="block font-medium">Use the rate on Meta&apos;s invoice when there is one</span><Help>{store.invoice_tax_percent !== null ? `The invoice of ${store.invoice_date} has ${store.invoice_tax_percent}%.` : "Meta gives invoices only to accounts on monthly invoicing. None found, so the rate above is used."}</Help></span></label>
      <label className="grid gap-1.5 text-sm font-medium">Profit margin, % <span className="sr-only">optional</span> <Help>What is left of each 100 of sales after the cost of the goods, before ads. By Advert uses it to say which campaigns make money: at 25%, a campaign breaks even at ROAS 4. Managers see the break-even ROAS. Leave empty if you aren&apos;t sure.</Help>
        <Input inputMode="decimal" maxLength={5} value={margin} placeholder="25" onChange={e => { setMargin(e.target.value); setMarginError(""); }} className={cn(fieldClass, "max-w-32")} /><FieldError text={marginError} /></label>
      <Button type="submit" disabled={busy} className="h-11 rounded-xl text-[15px] font-semibold">{busy ? "Saving…" : "Save"}</Button>
    </form>
  </Part>;
}
