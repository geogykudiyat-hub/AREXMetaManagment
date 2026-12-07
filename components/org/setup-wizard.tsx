"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Check, Copy, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CategoryList, CenterFields, Problem, asCategoryItems, logoData, LogoPicker, type CenterValues } from "@/components/org/center-parts";
import { errorText, field, orgSave, type Org } from "@/components/org/shared";
import { cn } from "@/lib/utils";

/**
 * Design option A: the step-by-step setup wizard, full screen. Creating an institution runs five steps (its details,
 * first center, that center's logo and categories, its manager, check); "Add center" runs the last four. Nothing is
 * saved until "Create": then one request makes everything at once, or nothing. What's typed is kept in this browser
 * tab (sessionStorage) until it's created, so a refresh or closing by mistake loses nothing.
 * Laptop: steps listed on the left. Phone and tablet: a progress bar on top, buttons fixed at the bottom.
 */
type Draft = {
  step: number;
  institution: { name: string; shortName: string; phone: string; email: string; address: string; gstNo: string };
  center: CenterValues;
  logo: string | null;
  categories: ReturnType<typeof asCategoryItems>;
  manager: { name: string; email: string; phone: string };
};
const empty = (): Draft => ({
  step: 0,
  institution: { name: "", shortName: "", phone: "", email: "", address: "", gstNo: "" },
  center: { name: "", code: "", city: "", address: "", phone: "" },
  logo: null, categories: [], manager: { name: "", email: "", phone: "" },
});
const emailOk = (text: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text.trim());

export function SetupWizard({ org, institution, onClose }: { org: Org; institution?: { id: string; name: string }; onClose: () => void }) {
  const key = `arex-setup:${institution?.id ?? "new"}`;
  const [d, setD] = useState<Draft>(() => {
    try { const saved = sessionStorage.getItem(key); if (saved) return { ...empty(), ...JSON.parse(saved) }; } catch { /* nothing saved */ }
    return empty();
  });
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<null | { centerId: string; password?: string }>(null);
  useEffect(() => { if (!done) try { sessionStorage.setItem(key, JSON.stringify(d)); } catch { /* storage full: keep going */ } }, [d, key, done]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey); document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = ""; };
  }, [onClose]);

  const steps = [...(institution ? [] : ["Institution details"]), "Center", "Logo and categories", "Manager", "Check and create"];
  const offset = institution ? 1 : 0; // step numbers below always count the institution step
  const at = Math.min(d.step, steps.length - 1);
  const kind = at + offset;
  const centerName = d.center.name.trim() || "the center";
  const patch = (change: Partial<Draft>) => { setD({ ...d, ...change }); setProblem(""); };
  const setIn = <K extends "institution" | "center" | "manager">(part: K) => (name: keyof Draft[K]) => (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    patch({ [part]: { ...d[part], [name]: event.target.value } } as Partial<Draft>);

  /** What stops a step from being finished, if anything. */
  const blocker = (k: number) => {
    if (k === 0 && !d.institution.name.trim()) return "Enter the institution's name.";
    if (k === 0 && d.institution.email.trim() && !emailOk(d.institution.email)) return "Enter a valid e-mail for the institution, or leave it empty.";
    if (k === 1 && !d.center.name.trim()) return "Enter the center's name.";
    if (k === 1 && !/^[A-Za-z0-9]{2,8}$/.test(d.center.code.trim())) return "Give the center a code of 2 to 8 letters or digits, like KOC.";
    if (k === 2 && !d.categories.some(c => c.name.trim())) return "Add at least one category.";
    if (k === 2 && d.categories.some(c => !c.name.trim())) return "Give every category a name.";
    if (k === 3 && !d.manager.name.trim()) return "Enter the manager's name.";
    if (k === 3 && !emailOk(d.manager.email)) return "Enter the manager's e-mail. They sign in with it.";
    return "";
  };
  const next = () => { const why = blocker(kind); if (why) { setProblem(why); return; } patch({ step: at + 1 }); };
  const go = (step: number) => patch({ step });

  const create = async () => {
    for (let k = offset; k < 4; k++) { const why = blocker(k); if (why) { setD({ ...d, step: k - offset }); setProblem(why); return; } }
    setBusy(true);
    const common = {
      center: { ...d.center, code: d.center.code.trim().toUpperCase() }, logo: d.logo,
      categories: d.categories.map(c => c.name.trim()), manager: d.manager,
    };
    try {
      const result = await orgSave(institution ? { action: "center_setup", institutionId: institution.id, ...common } : { action: "institution_setup", institution: d.institution, ...common });
      sessionStorage.removeItem(key);
      toast.success(institution ? "Center added" : "Institution created");
      setDone({ centerId: result.centerId ?? "", password: result.password });
    } catch (e) { setProblem(errorText(e)); } finally { setBusy(false); }
  };

  // Categories of other centers, to copy in one tap.
  const others = org.centers.filter(c => c.role === "admin" && (!institution || c.institutionId === institution.id) && org.categories.some(k => k.centerId === c.id && k.active));

  const title = institution ? `Add a center to ${institution.name}` : "Create institution";
  return <div role="dialog" aria-modal="true" aria-label={title} className="fixed inset-0 z-50 flex flex-col bg-surface">
    {/* Phone and tablet: progress on top */}
    <header className="border-b px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 sm:px-6 lg:hidden">
      <div className="flex items-center justify-between gap-3">
        <button type="button" onClick={onClose} aria-label="Close (what you typed is kept)" className="-ml-2 flex size-11 items-center justify-center rounded-full text-slate-600 hover:bg-slate-100"><X className="size-5" aria-hidden /></button>
        <p className="truncate text-sm font-medium text-slate-600">{done ? "Done" : `Step ${at + 1} of ${steps.length} · ${steps[at]}`}</p>
      </div>
      <div className="mt-2 h-1.5 rounded-full bg-slate-200"><div className="h-1.5 rounded-full bg-brand transition-all" style={{ width: `${done ? 100 : ((at + 1) / steps.length) * 100}%` }} /></div>
    </header>
    <div className="flex min-h-0 flex-1">
      {/* Laptop: the steps on the left */}
      <nav aria-label="Steps" className="hidden w-64 shrink-0 flex-col border-r bg-canvas px-5 py-6 lg:flex">
        <p className="text-sm font-semibold text-slate-700">{title}</p>
        <p className="mb-5 text-sm text-slate-500">{done ? "Done" : `Step ${at + 1} of ${steps.length}`}</p>
        <ol className="space-y-1">{steps.map((label, i) => {
          const finished = done || i < at;
          return <li key={label}><button type="button" disabled={Boolean(done) || i > at} onClick={() => go(i)} aria-current={i === at && !done ? "step" : undefined}
            className={cn("flex min-h-11 w-full items-center gap-3 rounded-lg px-2 text-left text-[15px]", i === at && !done ? "bg-brand-soft font-semibold text-brand-text" : "text-slate-700 enabled:hover:bg-brand-softer", i > at && !done && "text-slate-500")}>
            <span className={cn("flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold", finished ? "bg-brand text-white" : i === at ? "border-2 border-brand" : "border-2 border-slate-400")}>
              {finished ? <Check className="size-3.5" aria-hidden /> : i + 1}</span>{label}</button></li>;
        })}</ol>
        <button type="button" onClick={onClose} className="mt-auto h-11 rounded-lg text-left text-sm text-slate-600 hover:text-slate-900">Close · what you typed is kept</button>
      </nav>

      <div className="flex min-w-0 flex-1 flex-col">
      <main className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-2xl px-4 py-5 sm:px-6 lg:py-10">
          {done ? <Done password={done.password} manager={d.manager.name} centerId={done.centerId} centerName={centerName} onClose={onClose} /> : <>
          {kind === 0 && <Step title="Institution details" hint="Its name and how to reach it. Logos and categories belong to each center, next.">
            <label className="grid gap-1.5 text-sm font-medium">Name<Input autoFocus maxLength={80} value={d.institution.name} onChange={setIn("institution")("name")} placeholder="AREX Kids" className={field} /></label>
            <label className="grid gap-1.5 text-sm font-medium">Short name <span className="text-xs font-normal text-slate-500">Optional, shown where space is tight</span><Input maxLength={30} value={d.institution.shortName} onChange={setIn("institution")("shortName")} placeholder="AREX" className={field} /></label>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="grid gap-1.5 text-sm font-medium">Phone<Input type="tel" inputMode="tel" maxLength={20} value={d.institution.phone} onChange={setIn("institution")("phone")} placeholder="98765 43210" className={field} /></label>
              <label className="grid gap-1.5 text-sm font-medium">E-mail<Input type="email" maxLength={120} value={d.institution.email} onChange={setIn("institution")("email")} placeholder="hello@arex.in" className={field} /></label>
            </div>
            <label className="grid gap-1.5 text-sm font-medium">Address <span className="text-xs font-normal text-slate-500">Optional</span><textarea maxLength={300} rows={2} value={d.institution.address} onChange={setIn("institution")("address")} className="rounded-md border border-input px-3 py-2 text-base sm:text-sm" /></label>
            <label className="grid gap-1.5 text-sm font-medium">GST number <span className="text-xs font-normal text-slate-500">Optional</span><Input maxLength={20} value={d.institution.gstNo} onChange={setIn("institution")("gstNo")} placeholder="32ABCDE1234F1Z5" className={cn(field, "uppercase")} /></label>
          </Step>}
          {kind === 1 && <Step title={institution ? "The new center" : "First center"} hint="A shop or branch. You'll give it a logo, categories and a manager next.">
            <CenterFields v={d.center} set={setIn("center")} />
          </Step>}
          {kind === 2 && <Step title={`${centerName}: logo and categories`} hint="Its own logo, and what staff pick from when they record a sale here.">
            <fieldset className="space-y-2"><legend className="mb-2 font-semibold">Logo <span className="text-sm font-normal text-slate-500">Optional</span></legend>
              <LogoPicker preview={d.logo && logoData(d.logo)} centerName={d.center.name} onPick={logo => patch({ logo })} onRemove={() => patch({ logo: null })} /></fieldset>
            <fieldset className="space-y-2"><legend className="mb-2 font-semibold">Categories <span className="text-sm font-normal text-slate-500">At least one</span></legend>
              <CategoryList items={d.categories} onChange={categories => patch({ categories })} onProblem={setProblem} />
              {others.length > 0 && <label className="mt-2 grid gap-1.5 text-sm font-medium">Copy categories from another center
                <select value="" onChange={event => {
                  const names = org.categories.filter(c => c.centerId === event.target.value && c.active).map(c => c.name);
                  const have = new Set(d.categories.map(c => c.name.trim().toLowerCase()));
                  patch({ categories: [...d.categories, ...asCategoryItems(names.filter(n => !have.has(n.toLowerCase())).map(name => ({ name })), false)] });
                }} className="h-11 rounded-md border border-input bg-surface px-3 text-base sm:text-sm">
                  <option value="">Choose a center…</option>{others.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}
            </fieldset>
          </Step>}
          {kind === 3 && <Step title={`${centerName}'s manager`} hint="They set the value tiers and add the sales staff. You'll get a temporary password for them at the end.">
            <label className="grid gap-1.5 text-sm font-medium">Name<Input autoFocus maxLength={80} value={d.manager.name} onChange={setIn("manager")("name")} placeholder="Asha Menon" className={field} /></label>
            <label className="grid gap-1.5 text-sm font-medium">E-mail <span className="text-xs font-normal text-slate-500">They sign in with it</span><Input type="email" autoComplete="off" maxLength={120} value={d.manager.email} onChange={setIn("manager")("email")} placeholder="asha@arex.in" className={field} /></label>
            <label className="grid gap-1.5 text-sm font-medium">Phone <span className="text-xs font-normal text-slate-500">Optional</span><Input type="tel" inputMode="tel" maxLength={20} value={d.manager.phone} onChange={setIn("manager")("phone")} placeholder="98765 43210" className={field} /></label>
          </Step>}
          {kind === 4 && <Step title="Check and create" hint="Nothing is saved until you press Create.">
            <dl className="divide-y rounded-2xl border">
              {!institution && <Summary label="Institution" value={[d.institution.name, d.institution.phone, d.institution.email].filter(Boolean).join(" · ")} onChange={() => go(0)} />}
              <Summary label="Center" value={[d.center.name, d.center.code.toUpperCase(), d.center.city].filter(Boolean).join(" · ")} onChange={() => go(1 - offset)} />
              <Summary label="Logo" value={d.logo ? <img src={logoData(d.logo)} alt="Center logo" className="h-10 w-auto max-w-32 object-contain" /> : "None: the app's logo shows"} onChange={() => go(2 - offset)} />
              <Summary label="Categories" value={d.categories.map(c => c.name.trim()).join(", ")} onChange={() => go(2 - offset)} />
              <Summary label="Manager" value={`${d.manager.name} · ${d.manager.email}`} onChange={() => go(3 - offset)} />
            </dl>
          </Step>}
          <div className="mt-4"><Problem text={problem} /></div>
          </>}
        </div>
      </main>
    {!done && <footer className="border-t px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6">
      <div className="mx-auto flex w-full max-w-2xl gap-3 lg:justify-end">
        {at > 0 && <Button variant="outline" className="h-12 rounded-xl px-5 text-[15px] lg:h-11" onClick={() => go(at - 1)}>Back</Button>}
        {at < steps.length - 1
          ? <Button className="h-12 flex-1 rounded-xl text-[15px] font-semibold lg:h-11 lg:flex-none lg:px-6" onClick={next}>Next: {steps[at + 1].toLowerCase()}</Button>
          : <Button disabled={busy} className="h-12 flex-1 rounded-xl text-[15px] font-semibold lg:h-11 lg:flex-none lg:px-6" onClick={() => void create()}>{busy ? "Creating…" : institution ? "Create center and manager" : "Create everything"}</Button>}
      </div>
    </footer>}
      </div>
    </div>
  </div>;
}

function Step({ title, hint, children }: { title: string; hint: string; children: React.ReactNode }) {
  return <section className="space-y-5">
    <div><h2 className="text-xl font-bold tracking-tight sm:text-2xl">{title}</h2><p className="mt-1 text-sm text-slate-600 sm:text-[15px]">{hint}</p></div>
    {children}
  </section>;
}

function Summary({ label, value, onChange }: { label: string; value: React.ReactNode; onChange: () => void }) {
  return <div className="flex items-center gap-3 px-4 py-3">
    <dt className="w-24 shrink-0 text-sm text-slate-500">{label}</dt>
    <dd className="min-w-0 flex-1 text-sm break-words">{value}</dd>
    <button type="button" onClick={onChange} className="h-10 shrink-0 rounded-lg px-3 text-sm font-medium text-brand-text hover:bg-brand-softer">Change</button>
  </div>;
}

function Done({ password, manager, centerId, centerName, onClose }: { password?: string; manager: string; centerId: string; centerName: string; onClose: () => void }) {
  return <section className="space-y-5">
    <div className="flex size-12 items-center justify-center rounded-full bg-emerald-100 text-emerald-800"><Check className="size-6" aria-hidden /></div>
    <h2 className="text-2xl font-bold tracking-tight">{centerName} is ready</h2>
    {password ? <>
      <p className="text-[15px] text-slate-700">Give {manager} this temporary password in person or by phone. It&apos;s shown only now. They&apos;ll choose their own when they first sign in.</p>
      <div className="flex items-center gap-2 rounded-xl border bg-slate-50 p-3">
        <code className="min-w-0 flex-1 font-mono text-lg tracking-wider break-all select-all">{password}</code>
        <Button variant="outline" className="h-11 rounded-xl" onClick={() => void navigator.clipboard.writeText(password).then(() => toast.success("Copied"), () => toast.error("Couldn't copy. Select it instead."))}><Copy />Copy</Button>
      </div>
    </> : <p className="text-[15px] text-slate-700">{manager} already had a sign-in, so they use the same one here.</p>}
    <div className="flex flex-col gap-2 sm:flex-row">
      {centerId && <Link href={`/setup/centers/${centerId}`} onClick={onClose} className="flex h-12 items-center justify-center rounded-xl bg-brand px-5 text-[15px] font-semibold text-white hover:bg-brand-strong sm:h-11">Open {centerName}</Link>}
      <Button variant="outline" className="h-12 rounded-xl px-5 text-[15px] sm:h-11" onClick={onClose}>Back to Institutions Setup</Button>
    </div>
  </section>;
}
