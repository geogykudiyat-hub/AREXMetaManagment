"use client";
import { useState } from "react";
import { ArrowDown, ArrowUp, Eye, EyeOff, ImageUp, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { BrandLogo } from "@/components/brand-logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CountrySelect, PhoneField } from "@/components/ui/phone-field";
import { Sheet } from "@/components/ui/sheet";
import { errorText, field, orgSave, shrinkLogo } from "@/components/org/shared";
import { joinPhone, splitPhone } from "@/lib/phone";
import { cn } from "@/lib/utils";

/* Pieces shared by the setup wizard, the Institutions Setup list and a center's page. */

export function Problem({ text }: { text: string }) {
  return text ? <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">{text}</p> : null;
}

/**
 * Choosing a center's logo: a large preview and how it will sit in the menu, both uncropped. `value` is the shrunk
 * picture as base64 (or the address of the saved one); null for none.
 */
export function LogoPicker({ preview, centerName, onPick, onRemove }: { preview: string | null; centerName: string; onPick: (base64: string) => void; onRemove: () => void }) {
  const [problem, setProblem] = useState("");
  return <div className="space-y-3">
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
      <div className="flex h-24 w-full items-center justify-center rounded-2xl border bg-white p-3 sm:w-52 sm:shrink-0">
        {preview ? <img src={preview} alt="Logo preview" className="max-h-full max-w-full object-contain" /> : <span className="flex flex-col items-center gap-1 text-xs text-slate-500"><BrandLogo size={36} />No logo: the app&apos;s logo shows</span>}
      </div>
      <div className="min-w-0 space-y-2 text-sm text-slate-600">
        <p>Kept whole in its own shape (square or wide). Made small before upload, so it loads fast on phones.</p>
        {preview && <p className="flex items-center gap-2 rounded-lg border bg-surface px-2 py-1.5"><span className="text-xs text-slate-500">Menu:</span>
          <img src={preview} alt="" className="h-7 w-auto max-w-[84px] object-contain" /><span className="truncate font-semibold text-slate-800">{centerName || "This center"}</span></p>}
      </div>
    </div>
    <div className="flex flex-wrap gap-2">
      <label className="flex h-11 flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl border px-4 text-sm font-medium hover:bg-brand-softer focus-within:ring-2 focus-within:ring-brand/40">
        <ImageUp className="size-4" aria-hidden />{preview ? "Choose another" : "Choose a picture"}
        <input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="sr-only" onChange={async event => {
          const file = event.target.files?.[0]; event.target.value = "";
          if (!file) return;
          setProblem("");
          try { onPick(await shrinkLogo(file)); } catch (e) { setProblem(errorText(e, "That picture couldn't be used.")); }
        }} />
      </label>
      {preview && <Button type="button" variant="outline" className="h-11 rounded-xl text-rose-700" onClick={onRemove}>Remove</Button>}
    </div>
    <Problem text={problem} />
  </div>;
}
export const logoData = (base64: string) => `data:image/webp;base64,${base64}`;

/** A center's logo, changed later from its page. Administrators only. */
export function CenterLogoSheet({ centerId, centerName, current, onClose }: { centerId: string; centerName: string; current: string | null; onClose: () => void }) {
  const [data, setData] = useState<string | null | undefined>(undefined); // undefined: unchanged
  const [busy, setBusy] = useState(false); const [problem, setProblem] = useState("");
  const preview = data === undefined ? current : data && logoData(data);
  return <Sheet title={`Logo · ${centerName}`} onClose={onClose} className="sm:max-w-lg">
    <div className="space-y-4">
      <LogoPicker preview={preview} centerName={centerName} onPick={setData} onRemove={() => setData(null)} />
      <Problem text={problem} />
      <Button disabled={busy || data === undefined} className="h-11 w-full rounded-xl text-[15px] font-semibold" onClick={async () => {
        setBusy(true);
        try { await orgSave({ action: "logo", centerId, data: data ?? null }); toast.success(data ? "Logo saved" : "Logo removed"); onClose(); }
        catch (e) { setProblem(errorText(e)); } finally { setBusy(false); }
      }}>{busy ? "Saving…" : "Save logo"}</Button>
    </div>
  </Sheet>;
}

type Category = { id: string; name: string; active: boolean; key: string };
/**
 * Editing a list of category names. Saved ones can be hidden (not removed: past sales use them); new ones can be
 * removed. Shared by the wizard (all new) and a center's Categories sheet.
 */
export function CategoryList({ items, onChange, onProblem }: { items: Category[]; onChange: (items: Category[]) => void; onProblem: (text: string) => void }) {
  const [name, setName] = useState("");
  const add = () => {
    const clean = name.trim();
    if (!clean) return;
    if (items.some(i => i.name.trim().toLowerCase() === clean.toLowerCase())) { onProblem(`"${clean}" is already in the list.`); return; }
    onChange([...items, { id: "", name: clean, active: true, key: crypto.randomUUID() }]); setName(""); onProblem("");
  };
  const move = (index: number, by: number) => { const next = [...items]; const [item] = next.splice(index, 1); next.splice(index + by, 0, item); onChange(next); };
  const update = (index: number, change: Partial<Category>) => onChange(items.map((item, i) => i === index ? { ...item, ...change } : item));
  return <div className="space-y-3">
    <div className="flex gap-2">
      <Input maxLength={40} value={name} onChange={event => { setName(event.target.value); onProblem(""); }} onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); add(); } }}
        placeholder="Add a category, e.g. Frocks" aria-label="New category" className={field} />
      <Button type="button" variant="outline" className="h-11 rounded-xl" onClick={add}><Plus />Add</Button>
    </div>
    {items.length > 0 && <ul className="divide-y rounded-xl border">
      {items.map((item, index) => <li key={item.key} className={cn("flex items-center gap-1 py-1 pr-1 pl-2", !item.active && "bg-slate-50")}>
        <Input value={item.name} maxLength={40} aria-label={`Category ${index + 1}`} onChange={event => update(index, { name: event.target.value })} className={cn("h-10 min-w-0 flex-1 border-transparent shadow-none", !item.active && "text-slate-500 line-through")} />
        <button type="button" aria-label={`Move ${item.name} up`} disabled={index === 0} onClick={() => move(index, -1)} className="flex size-10 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-30"><ArrowUp className="size-4" aria-hidden /></button>
        <button type="button" aria-label={`Move ${item.name} down`} disabled={index === items.length - 1} onClick={() => move(index, 1)} className="flex size-10 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-30"><ArrowDown className="size-4" aria-hidden /></button>
        {item.id ? <button type="button" aria-label={item.active ? `Hide ${item.name}` : `Show ${item.name}`} aria-pressed={!item.active} onClick={() => update(index, { active: !item.active })} className="flex size-10 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100">{item.active ? <Eye className="size-4" aria-hidden /> : <EyeOff className="size-4" aria-hidden />}</button>
          : <button type="button" aria-label={`Remove ${item.name}`} onClick={() => onChange(items.filter((_, i) => i !== index))} className="flex size-10 shrink-0 items-center justify-center rounded-lg text-rose-700 hover:bg-rose-50"><Trash2 className="size-4" aria-hidden /></button>}
      </li>)}
    </ul>}
  </div>;
}
export const asCategoryItems = (list: Array<{ id?: string; name: string; active?: boolean }>, keepIds = true): Category[] =>
  list.map(c => ({ id: keepIds ? c.id ?? "" : "", name: c.name, active: c.active ?? true, key: crypto.randomUUID() }));

/** A center's categories, changed from its page. Administrators only. */
export function CategoriesSheet({ centerId, centerName, categories, onClose }: { centerId: string; centerName: string; categories: Array<{ id: string; name: string; active: boolean }>; onClose: () => void }) {
  const [items, setItems] = useState(() => asCategoryItems(categories));
  const [busy, setBusy] = useState(false); const [problem, setProblem] = useState("");
  return <Sheet title={`Categories · ${centerName}`} onClose={onClose}>
    <div className="space-y-4">
      <p className="text-sm text-slate-600">Staff pick from these when they record a sale here. Hide one you no longer sell: past sales keep it.</p>
      <CategoryList items={items} onChange={setItems} onProblem={setProblem} />
      <Problem text={problem} />
      <Button disabled={busy} className="h-11 w-full rounded-xl text-[15px] font-semibold" onClick={async () => {
        if (items.some(i => !i.name.trim())) { setProblem("Give every category a name."); return; }
        if (!items.some(i => i.active)) { setProblem("Keep at least one category showing, or staff can't record sales here."); return; }
        setBusy(true);
        try { await orgSave({ action: "categories", centerId, items: items.map(i => ({ ...(i.id ? { id: i.id } : {}), name: i.name.trim(), active: i.active })) }); toast.success("Categories saved"); onClose(); }
        catch (e) { setProblem(errorText(e)); } finally { setBusy(false); }
      }}>{busy ? "Saving…" : "Save categories"}</Button>
    </div>
  </Sheet>;
}

/** Changes a center's details, or closes it for now. Administrators only. */
export function CenterSheet({ center, onClose }: { center: { id: string; name: string; code: string; city: string; address: string; phone: string; gstNo: string; country: string; active: boolean }; onClose: () => void }) {
  const [v, setV] = useState(() => { const p = splitPhone(center.phone, center.country); return { name: center.name, code: center.code, city: center.city, address: center.address, phone: p.local, phoneCountry: p.iso, gstNo: center.gstNo, country: center.country, active: center.active }; });
  const [busy, setBusy] = useState(false); const [problem, setProblem] = useState("");
  const patch = (change: Partial<CenterValues>) => { setV({ ...v, ...change }); setProblem(""); };
  const set = (key: keyof CenterValues) => (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => patch({ [key]: event.target.value });
  return <Sheet title="Center details" onClose={onClose}>
    <form className="space-y-4" onSubmit={async event => {
      event.preventDefault();
      const values = centerValues(v);
      if (typeof values === "string") { setProblem(values); return; }
      setBusy(true);
      try { await orgSave({ action: "center", id: center.id, ...values, active: v.active }); toast.success("Saved"); onClose(); } catch (e) { setProblem(errorText(e)); } finally { setBusy(false); }
    }}>
      <CenterFields v={v} set={set} patch={patch} />
      <label className="flex min-h-11 items-center gap-3 text-sm font-medium"><input type="checkbox" className="size-5 accent-[var(--brand)]" checked={!v.active} onChange={event => setV({ ...v, active: !event.target.checked })} />Closed for now (hidden from staff; nothing is deleted)</label>
      <Problem text={problem} />
      <Button type="submit" disabled={busy} className="h-11 w-full rounded-xl text-[15px] font-semibold">{busy ? "Saving…" : "Save"}</Button>
    </form>
  </Sheet>;
}

/** `phone` is as typed, beside `phoneCountry`; `country` is the center's own, which phone boxes there start on. */
export type CenterValues = { name: string; code: string; city: string; address: string; phone: string; phoneCountry: string; gstNo: string; country: string };
export const emptyCenter = (): CenterValues => ({ name: "", code: "", city: "", address: "", phone: "", phoneCountry: "IN", gstNo: "", country: "IN" });
/** What is sent to save a center, or what to fix first. */
export function centerValues(v: CenterValues) {
  const phone = v.phone.trim() ? joinPhone(v.phoneCountry, v.phone) : "";
  if (phone === null) return "Enter the center's phone number in full, or leave it empty.";
  return { name: v.name, code: v.code, city: v.city, address: v.address, phone, gstNo: v.gstNo, country: v.country };
}
/** Name, code, country, city, phone, address and GST number of a center. Two columns from tablet width. */
export function CenterFields({ v, set, patch, autoFocus = true }: { v: CenterValues; set: (key: keyof CenterValues) => (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => void; patch: (change: Partial<CenterValues>) => void; autoFocus?: boolean }) {
  return <>
    <div className="grid grid-cols-[minmax(0,1fr)_6.5rem] gap-3 sm:gap-4">
      <label className="grid gap-1.5 text-sm font-medium">Name<Input required autoFocus={autoFocus} maxLength={80} value={v.name} onChange={set("name")} placeholder="Kochi, MG Road" className={field} /></label>
      <label className="grid gap-1.5 text-sm font-medium">Code<Input required maxLength={8} pattern="[A-Za-z0-9]{2,8}" title="2 to 8 letters or digits" value={v.code} onChange={set("code")} placeholder="KOC" className={cn(field, "uppercase")} /></label>
    </div>
    <div className="grid gap-4 sm:grid-cols-2">
      <label className="grid gap-1.5 text-sm font-medium">Country <span className="text-xs font-normal text-slate-500">Phone numbers here start with its code</span>
        {/* The center's phone follows while it's still empty. */}
        <CountrySelect value={v.country} onChange={country => patch({ country, ...(v.phone.trim() ? {} : { phoneCountry: country }) })} /></label>
      <label className="grid gap-1.5 text-sm font-medium">City<Input maxLength={60} value={v.city} onChange={set("city")} placeholder="Kochi" className={field} /></label>
    </div>
    <div className="grid gap-1.5 text-sm font-medium"><span id="center-phone">Phone <span className="text-xs font-normal text-slate-500">Optional</span></span>
      <PhoneField aria-labelledby="center-phone" country={v.phoneCountry} pinned={v.country} onCountry={phoneCountry => patch({ phoneCountry })} value={v.phone} onChange={phone => patch({ phone })} maxLength={20} /></div>
    <label className="grid gap-1.5 text-sm font-medium">Address <span className="text-xs font-normal text-slate-500">Optional</span><textarea maxLength={300} rows={2} value={v.address} onChange={set("address")} className="rounded-md border border-input px-3 py-2 text-base sm:text-sm" /></label>
    <label className="grid gap-1.5 text-sm font-medium">GST number <span className="text-xs font-normal text-slate-500">Optional</span><Input maxLength={20} value={v.gstNo} onChange={set("gstNo")} placeholder="32ABCDE1234F1Z5" autoCapitalize="characters" className={cn(field, "uppercase")} /></label>
  </>;
}

/** Deleting a center or an institution: type its name to confirm. Restorable for 30 days. Administrators only. */
export function DeleteSheet({ kind, id, name, consequence, onClose, onDeleted }: { kind: "center" | "institution"; id: string; name: string; consequence: string; onClose: () => void; onDeleted: () => void }) {
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false); const [problem, setProblem] = useState("");
  const matches = typed.trim().toLowerCase() === name.trim().toLowerCase();
  return <Sheet title={`Delete ${name}?`} onClose={onClose}>
    <form className="space-y-4" onSubmit={async event => {
      event.preventDefault();
      if (!matches) return;
      setBusy(true);
      try { await orgSave({ action: "delete", kind, id, confirm: typed }); toast.success(`${name} deleted. Restore it from Recently deleted within 30 days.`); onDeleted(); }
      catch (e) { setProblem(errorText(e)); } finally { setBusy(false); }
    }}>
      <p className="text-sm text-slate-700">{consequence}</p>
      <p className="text-sm text-slate-700">It stays in <b>Recently deleted</b> for 30 days, where you can restore it. After that it&apos;s gone for good. Past sales stay in reports.</p>
      <label className="grid gap-1.5 text-sm font-medium"><span>Type <b className="font-semibold select-all">{name}</b> to confirm</span>
        <Input autoFocus autoComplete="off" value={typed} onChange={event => { setTyped(event.target.value); setProblem(""); }} className={field} /></label>
      <Problem text={problem} />
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" className="h-11 rounded-xl" onClick={onClose}>Cancel</Button>
        <Button type="submit" disabled={busy || !matches} className="h-11 rounded-xl bg-rose-700 text-[15px] font-semibold text-white hover:bg-rose-800">{busy ? "Deleting…" : `Delete ${kind}`}</Button>
      </div>
    </form>
  </Sheet>;
}
