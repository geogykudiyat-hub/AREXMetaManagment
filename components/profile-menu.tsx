"use client";
import { useState } from "react";
import { ChevronRight, LogOut } from "lucide-react";
import { Sheet } from "@/components/ui/sheet";
import { signOut, type SessionUser } from "@/components/use-session";
import { legalPages } from "@/lib/site";

const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map(part => part[0]?.toUpperCase() ?? "").join("") || "?";

/**
 * Design option A, phone and tablet: the person's initials in the header open their profile sheet (name, e-mail, role,
 * the legal pages and Sign out). Nothing is fetched: everything shown is already in the session.
 */
export function ProfileButton({ user, role }: { user: SessionUser; role: string }) {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" onClick={() => setOpen(true)} aria-label="Profile" title="Profile" aria-haspopup="dialog"
      className="flex size-11 items-center justify-center rounded-full hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40">
      <span aria-hidden className="flex size-8 items-center justify-center rounded-full bg-brand-soft text-xs font-bold text-brand-text">{initials(user.fullName)}</span>
    </button>
    {open && <Sheet title="Profile" onClose={() => setOpen(false)}>
      <div className="flex items-center gap-3">
        <span aria-hidden className="flex size-12 shrink-0 items-center justify-center rounded-full bg-brand-soft text-base font-bold text-brand-text">{initials(user.fullName)}</span>
        <div className="min-w-0">
          <p className="truncate font-semibold">{user.fullName}</p>
          <p className="truncate text-sm text-slate-500">{user.email}</p>
          <p className="mt-0.5 text-xs font-medium text-brand-text">{role}</p>
        </div>
      </div>
      <LegalLinks className="mt-5" />
      <button type="button" onClick={() => void signOut()} className="mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-xl border text-sm font-semibold text-slate-700 hover:bg-slate-100">
        <LogOut className="size-4" aria-hidden />Sign out</button>
    </Sheet>}
  </>;
}

/** The legal pages as a list of rows (profile sheet). Plain links: never prefetched. */
function LegalLinks({ className = "" }: { className?: string }) {
  return <nav aria-label="Legal" className={className}>
    <p className="mb-1 text-xs font-semibold tracking-wide text-slate-500 uppercase">Legal</p>
    <ul className="divide-y rounded-xl border">
      {legalPages.map(page => <li key={page.href}><a href={page.href} className="flex h-12 items-center justify-between px-4 text-sm font-medium hover:bg-brand-softer">
        {page.label}<ChevronRight className="size-4 text-slate-400" aria-hidden /></a></li>)}
    </ul>
  </nav>;
}

/** Laptop sidebar: the legal pages as small links under the person's name. */
export function SidebarLegalLinks() {
  return <nav aria-label="Legal" className="flex flex-wrap gap-x-3 gap-y-0.5 px-3 pt-2 text-xs text-slate-500">
    {legalPages.map(page => <a key={page.href} href={page.href} className="py-0.5 hover:text-slate-800 hover:underline">{page.label}</a>)}
  </nav>;
}
