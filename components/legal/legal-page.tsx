import Link from "next/link";
import { BrandLogo } from "@/components/brand-logo";
import { legalDetails, legalPages, pwaName } from "@/lib/site";

/*
 * The legal pages (design option A): plain documents anyone can open, signed in or not. Server-only and fully
 * static: no client JavaScript of their own, no data requests, served from the cache.
 */

export type LegalSection = { id: string; title: string; body: React.ReactNode };

/** A detail from lib/site.ts `legalDetails`, or a highlighted [placeholder] while it is still empty. */
export function Fill({ value, label }: { value: string; label: string }) {
  return value ? <>{value}</> : <mark className="rounded bg-amber-100 px-1 text-amber-950">[{label}]</mark>;
}
export function ContactEmail() {
  const email = legalDetails.contactEmail;
  return email ? <a href={`mailto:${email}`}>{email}</a> : <Fill value="" label="Contact e-mail" />;
}
export function ContactPhone() {
  const phone = legalDetails.contactPhone;
  return phone ? <a href={`tel:${phone.replace(/\s/g, "")}`} className="whitespace-nowrap">{phone}</a> : <Fill value="" label="Contact phone" />;
}

const missing = (["contactEmail", "contactPhone", "grievanceOfficer", "courts"] as const).some(key => !legalDetails[key]);

export function LegalPage({ title, intro, sections }: { title: string; intro: React.ReactNode; sections: LegalSection[] }) {
  const contents = <ol className="space-y-1 text-sm">
    {sections.map((s, i) => <li key={s.id}><a href={`#${s.id}`} className="flex gap-2 rounded-md px-2 py-1.5 text-slate-600 hover:bg-brand-softer hover:text-brand-text">
      <span className="w-5 shrink-0 text-right tabular-nums text-slate-400">{i + 1}.</span>{s.title}</a></li>)}
  </ol>;
  return <div className="flex min-h-dvh flex-col bg-background text-foreground">
    <header className="border-b bg-surface pt-[env(safe-area-inset-top)]">
      <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-3 px-4 sm:px-6">
        <Link href="/" prefetch={false} className="flex items-center rounded-lg">
          <BrandLogo size={40} alt={pwaName} /></Link>
        <Link href="/" prefetch={false} className="flex h-11 items-center rounded-lg px-3 text-sm font-medium text-slate-600 hover:bg-slate-100">Back to {pwaName}</Link>
      </div>
    </header>

    <div className="mx-auto w-full max-w-5xl flex-1 px-4 pt-6 pb-14 sm:px-6 sm:pt-10 lg:grid lg:grid-cols-[220px_minmax(0,1fr)] lg:gap-12">
      {/* Laptop: the contents stay beside the text. */}
      <nav aria-label="On this page" className="hidden lg:block">
        <div className="sticky top-8"><p className="mb-2 px-2 text-xs font-semibold tracking-wide text-slate-500 uppercase">On this page</p>{contents}</div>
      </nav>

      <article className="min-w-0 max-w-[70ch]">
        <p className="text-xs font-bold tracking-[0.18em] text-brand-text uppercase">Legal</p>
        <h1 className="mt-1 font-serif text-4xl text-foreground sm:text-5xl">{title}</h1>
        <p className="mt-3 text-sm text-slate-500">Last updated {legalDetails.updated}</p>

        {missing && <p role="note" className="mt-5 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
          <strong>Draft.</strong> Highlighted details are still to be filled in.</p>}

        {/* Phone and tablet: the contents fold away above the text (no script needed). */}
        <details className="group mt-6 rounded-xl border bg-surface lg:hidden">
          <summary className="flex h-12 cursor-pointer list-none items-center justify-between px-4 text-sm font-semibold [&::-webkit-details-marker]:hidden">
            On this page<span aria-hidden className="text-slate-400 transition-transform group-open:rotate-180">▾</span></summary>
          <div className="border-t px-2 py-2">{contents}</div>
        </details>

        <div className="legal-prose mt-6 text-[15px] leading-relaxed text-slate-700 sm:text-base">
          {intro}
          {sections.map((s, i) => <section key={s.id} id={s.id} className="scroll-mt-6">
            <h2>{i + 1}. {s.title}</h2>
            {s.body}
          </section>)}
        </div>
      </article>
    </div>

    <footer className="border-t bg-surface pb-[env(safe-area-inset-bottom)]">
      <div className="mx-auto flex max-w-5xl flex-col gap-3 px-4 py-6 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <nav aria-label="Legal" className="flex flex-wrap gap-x-4 gap-y-1">
          {legalPages.map(page => <a key={page.href} href={page.href} className="py-1 hover:text-slate-800 hover:underline">{page.label}</a>)}
        </nav>
        <p>Questions: <a href={`mailto:${legalDetails.contactEmail}`} className="hover:text-slate-800 hover:underline">{legalDetails.contactEmail}</a></p>
      </div>
    </footer>
  </div>;
}
