"use client";
import { FormEvent, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PhoneField } from "@/components/ui/phone-field";
import { Sheet } from "@/components/ui/sheet";
import type { SessionUser } from "@/components/use-session";
import { cleanPhone, enq, enquiryNo, sources } from "@/components/enquiries/shared";
import { calendarFor, refreshOrgIfOld, categoriesOf, useOrg } from "@/components/org/shared";
import { istDate, slotFrom } from "@/lib/enquiry-schedule";
import { AdvertPicker, advertInput, noAdvert, useAdverts, type Advert } from "@/components/enquiries/advert-picker";
import { CategoryPicker, splitProducts } from "@/components/enquiries/category-picker";

const field = "h-11 text-base sm:text-sm";
/** A new chat should get a reply within 30 minutes; after that it shows as overdue. */
const replyWithinMs = 30 * 60_000;

type Created = { id?: string; no?: number; repeated?: boolean; taken?: boolean; owner?: string };

/** Registers a new chat. Only the phone number is required, so it takes seconds while the customer waits. */
export function NewEnquiry({ user, staff, onClose, onCreated, onOpen }: { user: SessionUser; staff: Map<string, string>; onClose: () => void; onCreated: (id: string) => void; onOpen: (id: string) => void }) {
  // One key per form: pressing Save twice, or on a slow connection, still makes only one enquiry.
  const requestKey = useRef(crypto.randomUUID());
  const [phone, setPhone] = useState(""); const [name, setName] = useState("");
  const [source, setSource] = useState("AD"); const [categories, setCategories] = useState<string[]>([]);
  const [products, setProducts] = useState("");
  const [owner, setOwner] = useState(String(user.id));
  const [busy, setBusy] = useState(false); const [problem, setProblem] = useState("");
  const [taken, setTaken] = useState<{ id: string; no: number; owner?: string } | null>(null);
  const admin = user.role === "admin";
  // The center it is registered to. Administrators register for every institution (inside the one they chose);
  // staff for their own centers. With one center to choose from, it is used without asking.
  const org = useOrg();
  // Hours and days off saved elsewhere since this device last asked.
  useEffect(() => { refreshOrgIfOld(); }, []);
  const centers = (org?.centers ?? []).filter(c => c.active !== false);
  const [centerId, setCenterId] = useState("");
  const chosenCenter = centers.length === 1 ? centers[0].id : centerId;
  const [advert, setAdvert] = useState<Advert>(noAdvert); const [advertProblem, setAdvertProblem] = useState("");
  const adverts = useAdverts(chosenCenter, source === "AD");
  const institutionName = (id: string) => org?.institutions.find(i => i.id === id)?.name ?? "";
  const manyInstitutions = new Set(centers.map(c => c.institutionId)).size > 1;
  // The categories the chosen center's manager set up (Setup → the center → Categories).
  // Phone numbers start on the chosen center's country (Setup → the center → Details) until another is picked.
  const centerCountry = centers.find(c => c.id === chosenCenter)?.country ?? (centers.length ? centers[0].country : undefined) ?? "IN";
  const [pickedCountry, setPickedCountry] = useState<string | null>(null);
  const country = pickedCountry ?? centerCountry;
  const centerCategories = org && chosenCenter ? categoriesOf(org, chosenCenter).filter(c => c.active).map(c => c.name) : [];

  async function submit(event: FormEvent) {
    event.preventDefault();
    const number = cleanPhone(phone, country);
    if (!number) { setProblem(country === "IN" ? "Enter a 10-digit mobile number." : "Enter the full phone number, without the country code."); return; }
    if (centers.length > 1 && !chosenCenter) { setProblem("Choose the center this enquiry is for."); return; }
    if (source === "AD" && adverts?.length && !advert.campaign) { setAdvertProblem("Choose the campaign, or Not sure."); return; }
    setBusy(true); setProblem(""); setTaken(null);
    try {
      const id = crypto.randomUUID(); const now = Date.now();
      // On a day off (the center closed, or the person handling it away), the first call is the next open day's.
      const cal = calendarFor(org, chosenCenter, owner);
      const start = cal.off?.includes(istDate(now)) ? slotFrom(now, cal).start : now;
      const result = await enq<Created>("enq_create", {
        row: { id, request_key: requestKey.current, phone: number, name: name.trim(), source, categories: categories.filter(c => centerCategories.includes(c)), owner_id: owner, center_id: chosenCenter || undefined,
          track: "new", due_at: new Date(start).toISOString(), due_end: new Date(start + replyWithinMs).toISOString() },
        items: splitProducts(products).map(name => ({ id: crypto.randomUUID(), name })),
        events: [["Added", sources[source]]],
        ...(source === "AD" && adverts?.length ? { advert: advertInput(advert) } : {}),
      });
      if (result.taken && result.id && result.no) { setTaken({ id: result.id, no: result.no, owner: result.owner }); return; }
      if (result.taken) { setProblem("This number already has an open enquiry that you can't see. Ask an administrator."); return; }
      onCreated(result.id ?? id);
    } catch (createError) { setProblem(createError instanceof Error ? createError.message : "Couldn't add the enquiry."); }
    finally { setBusy(false); }
  }

  return <Sheet title="New enquiry" onClose={onClose}>
    <form onSubmit={event => void submit(event)} className="space-y-4">
      <div className="grid gap-1.5 text-sm font-medium"><span id="enquiry-phone">Phone number</span>
        <PhoneField aria-labelledby="enquiry-phone" autoFocus required country={country} pinned={centerCountry} onCountry={iso => { setPickedCountry(iso); setProblem(""); setTaken(null); }}
          value={phone} onChange={text => { setPhone(text); setProblem(""); setTaken(null); }} aria-invalid={Boolean(problem)} />
      </div>
      {taken && <div role="alert" className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
        This number is already open as {enquiryNo(taken.no)}{taken.owner && taken.owner !== String(user.id) ? `, handled by ${staff.get(taken.owner) ?? "a colleague"}` : ""}.
        {(admin || taken.owner === String(user.id)) && <button type="button" className="ml-1 font-semibold underline" onClick={() => onOpen(taken.id)}>Open it</button>}
      </div>}
      <label className="grid gap-1.5 text-sm font-medium">Name <span className="text-xs font-normal text-slate-500">Optional</span>
        <Input value={name} onChange={event => setName(event.target.value)} maxLength={80} placeholder="Priya" className={field} />
      </label>
      {centers.length > 1 && <label className="grid gap-1.5 text-sm font-medium">Center
        <select required value={centerId} onChange={event => { setCenterId(event.target.value); setCategories([]); setAdvert(noAdvert); setAdvertProblem(""); setProblem(""); }} className="h-11 rounded-md border border-input bg-surface px-3 text-base sm:text-sm">
          <option value="" disabled>Choose the center it&apos;s for</option>
          {manyInstitutions
            ? [...new Set(centers.map(c => c.institutionId))].map(i => <optgroup key={i} label={institutionName(i)}>
              {centers.filter(c => c.institutionId === i).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup>)
            : centers.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select></label>}
      {centers.length === 1 && <p className="text-sm text-slate-600">Registered to <span className="font-medium text-slate-900">{centers[0].name}</span></p>}
      <fieldset><legend className="mb-1.5 text-sm font-medium">Came from</legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{Object.entries(sources).map(([value, label]) => <button key={value} type="button" aria-pressed={source === value} onClick={() => setSource(value)}
          className={`h-11 rounded-xl border text-sm font-medium ${source === value ? "border-brand bg-brand text-white" : "hover:bg-brand-softer"}`}>{label}</button>)}</div>
      </fieldset>
      {source === "AD" && chosenCenter && <AdvertPicker list={adverts} value={advert} problem={advertProblem} onChange={next => { setAdvert(next); setAdvertProblem(""); }} />}
      <CategoryPicker options={centerCategories} value={categories} onChange={setCategories} label="Category they want"
        disabledText={centers.length > 1 && !chosenCenter ? "Choose the center first" : undefined} />
      <label className="grid gap-1.5 text-sm font-medium">Products asked for <span className="text-xs font-normal text-slate-500">Optional · type them as they say them, one per line or with commas</span>
        <textarea value={products} onChange={event => setProducts(event.target.value)} rows={2} maxLength={1000} placeholder="Gold chain 22 g, ruby earrings"
          className="w-full rounded-md border border-input bg-transparent px-3 py-2 text-base outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 sm:text-sm" /></label>
      {admin && staff.size > 1 && <label className="grid gap-1.5 text-sm font-medium">Handled by
        <select value={owner} onChange={event => setOwner(event.target.value)} className="h-11 rounded-md border border-input bg-surface px-3 text-base sm:text-sm">
          {[...staff].map(([staffId, staffName]) => <option key={staffId} value={staffId}>{staffName}</option>)}</select></label>}
      {problem && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">{problem}</p>}
      <Button type="submit" disabled={busy} className="h-11 w-full rounded-xl text-[15px] font-semibold">{busy ? "Adding…" : "Add enquiry"}</Button>
    </form>
  </Sheet>;
}
