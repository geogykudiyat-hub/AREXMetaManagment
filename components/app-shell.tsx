"use client";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Building2, ChartColumn, House, Inbox, LayoutDashboard, LayoutGrid, LogOut, Megaphone, PhoneCall, Users, Workflow, UsersRound } from "lucide-react";
import { Lockup } from "@/components/brand-logo";
import { AlertBell } from "@/components/alert-bell";
import { UpdateButton } from "@/components/app-update";
import { applyTheme } from "@/components/theme";
import { InstallBanner, InstallButton } from "@/components/pwa";
import { signOut, type SessionUser } from "@/components/use-session";
import { OutcomeHost } from "@/components/enquiries/outcome-window";
import { ProfileButton, SidebarLegalLinks } from "@/components/profile-menu";
import { enq, useStaff } from "@/components/enquiries/shared";
import { logoUrl, useOrg } from "@/components/org/shared";
import { cn } from "@/lib/utils";

/* ---------------------------------------------------------------- the menus */

type Page = { href: string; label: string; icon: typeof Inbox; admin?: boolean };
type Section = { key: string; label: string; icon: typeof Inbox; pages: Page[]; admin?: boolean; managers?: boolean };
const sections: Section[] = [
  { key: "home", label: "Home", icon: House, pages: [
    { href: "/", label: "Dashboard", icon: LayoutDashboard },
  ] },
  { key: "enquiries", label: "Enquiries", icon: Inbox, pages: [
    { href: "/calls", label: "Call queue", icon: PhoneCall },
    { href: "/report", label: "Report", icon: ChartColumn },
  ] },
  { key: "customers", label: "Customers", icon: Users, pages: [
    { href: "/customers", label: "Customers", icon: Users },
  ] },
  // Managers see Flow, Report, By Advert and Audience for their centers (switching audiences on or off); administrators
  // also make audiences. Set-up stays in each center's page (Institutions Setup). Sales staff never see Meta Ads.
  { key: "meta", label: "Meta Ads", icon: Megaphone, managers: true, pages: [
    { href: "/meta-ads", label: "Flow", icon: Workflow },
    { href: "/meta-ads/report", label: "Report", icon: ChartColumn },
    { href: "/meta-ads/adverts", label: "By Advert", icon: Megaphone },
    { href: "/meta-ads/audience", label: "Audience", icon: UsersRound },
  ] },
  { key: "settings", label: "Settings", icon: Building2, managers: true, pages: [
    { href: "/setup", label: "Institutions Setup", icon: Building2 },
  ] },
];
/** A page and the pages under it (/setup/centers/… belongs to /setup). */
const within = (path: string, href: string) => path === href || (href !== "/" && path.startsWith(`${href}/`));
const sectionFor = (path: string) => sections.find(s => s.pages.some(p => within(path, p.href))) ?? sections[0];
/** The most specific page: /meta-ads/report is Report, not Flow (/meta-ads). */
const pageFor = (path: string) => sections.flatMap(s => s.pages).filter(p => within(path, p.href)).sort((a, b) => b.href.length - a.href.length)[0];

/* ---------------------------------------------------------------- one "has anything changed?" check for every screen */

/** [kind, enquiry number, owner id, enquiry id], as enquiries.enq_pulse lists them. */
export type Alert = [string, number, string, string];
/**
 * The pulse's counts (enquiries.enq_pulse): an administrator's are everyone's in their view, everyone else's their own.
 * todo: to call today; mine: of those, the person's own; over: overdue; hot: open Hot leads; won: sold in 7 days; contacts:
 * the person's numbers not yet saved to their phone.
 */
export type PulseCounts = { todo: number; mine: number; over: number; open: number; hot: number; won: number; contacts: number };
type Pulse = { rev?: string; alerts: Alert[]; counts?: PulseCounts; clear: (alerts: Alert[]) => void; user: SessionUser; staff: Map<string, string> };
const PulseContext = createContext<Pulse | null>(null);
export function usePulse() {
  const pulse = useContext(PulseContext);
  if (!pulse) throw new Error("usePulse is only for screens inside AppShell.");
  return pulse;
}
/** How often an open screen asks "has anything changed?" (a few bytes when nothing has). */
const pulseEveryMs = 30_000;

function useAppPulse(user: SessionUser) {
  const [rev, setRev] = useState<string | undefined>(undefined);
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [counts, setCounts] = useState<PulseCounts | undefined>(undefined);
  const last = useRef<string | undefined>(undefined);
  // An administrator watches everyone's enquiries (and the team alerts); a member only their own (the server sees to it).
  const owner = user.role === "admin" ? undefined : String(user.id);
  useEffect(() => {
    let live = true;
    const tick = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const pulse = await enq<{ same?: boolean; rev?: string; alerts?: Alert[] } & Partial<PulseCounts>>("enq_pulse", { owner, rev: last.current });
        if (!live || pulse.same) return;
        last.current = pulse.rev; setRev(pulse.rev); setAlerts(pulse.alerts ?? []);
        const n = (v: unknown) => Number(v) || 0;
        setCounts({ todo: n(pulse.todo), mine: n(pulse.mine), over: n(pulse.over), open: n(pulse.open), hot: n(pulse.hot), won: n(pulse.won), contacts: n(pulse.contacts) });
      } catch { /* the next tick tries again */ }
    };
    void tick();
    const timer = window.setInterval(() => void tick(), pulseEveryMs);
    const onVisible = () => { if (document.visibilityState === "visible") void tick(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { live = false; window.clearInterval(timer); document.removeEventListener("visibilitychange", onVisible); };
  }, [owner]);
  const clear = useCallback((gone: Alert[]) => {
    const key = (a: Alert) => `${a[0]}|${a[3]}`;
    const drop = new Set(gone.map(key));
    setAlerts(current => current.filter(a => !drop.has(key(a))));
    // Saved on the server, so the alert stays cleared on this person's other devices too.
    void enq("enq_alert_clear", { items: gone.map(a => [a[0], a[3]]) }).catch(() => { last.current = undefined; });
  }, []);
  return { rev, alerts, counts, clear };
}

/* ---------------------------------------------------------------- the frame */

/**
 * Design option A: a sidebar with both menus from 1024 px; an icon rail and tabs for the pages from 768 px; on phones a
 * bar of tabs at the bottom (administrators, who have both menus) and the pages as tabs along the top.
 */
export function AppShell({ user, children, onChooseView }: { user: SessionUser; children: React.ReactNode; onChooseView?: () => void }) {
  const path = usePathname();
  const admin = user.role === "admin";
  const staff = useStaff(user.id);
  const pulse = useAppPulse(user);
  const org = useOrg();
  // Settings and Meta ads are for administrators and center managers; pages marked admin for administrators only.
  const mine = sections.filter(s => s.managers ? admin || Boolean(org?.me.manages) : !s.admin || admin)
    .map(s => ({ ...s, pages: s.pages.filter(p => !p.admin || admin) }));
  // The center whose logo and theme the app wears: an administrator's chosen center (none when they chose a whole
  // institution or everything); for staff the first of their centers with a logo, else their first.
  const viewCenter = admin && user.view?.centerId ? org?.centers.find(c => c.id === user.view?.centerId) : undefined;
  const homeCenter = admin ? viewCenter : org?.centers.find(c => c.logoHash) ?? org?.centers[0];
  const brandLogo = homeCenter?.logoHash ? logoUrl(homeCenter.logoHash, homeCenter.id) : undefined;
  const theme = homeCenter?.theme ?? "navy";
  // Applied once the org data is here (until then the theme remembered from last time stays); Center settings → Theme
  // previews others and asks for this one back when it closes.
  useEffect(() => {
    if (!org) return;
    applyTheme(theme);
    const restore = () => applyTheme(theme);
    window.addEventListener("theme-restore", restore);
    return () => window.removeEventListener("theme-restore", restore);
  }, [org, theme]);
  // Administrators: the grid icon beside the bell goes back to Admin home, where they open another center.
  const view = admin && onChooseView ? user.view : undefined;
  const lockup = (size: number) => <Lockup logo={brandLogo} name={homeCenter?.name} size={size} />;
  const section = mine.find(s => s.key === sectionFor(path).key) ?? sectionFor(path);
  const page = pageFor(path);
  const bottomTabs = mine.length > 1;

  return <PulseContext.Provider value={{ ...pulse, user, staff }}>
    <div className="flex min-h-dvh bg-background">
      {/* Laptop: sidebar */}
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col border-r bg-surface lg:flex" aria-label="Menu">
        <nav className="flex-1 space-y-5 overflow-y-auto px-3 pt-5 pb-2">
          {mine.map(s => <div key={s.key}>
            <p className="px-3 text-xs font-semibold tracking-wide text-slate-500 uppercase">{s.label}</p>
            <ul className="mt-1.5 space-y-0.5">
              {s.pages.map(p => <li key={p.href}><Link href={p.href} aria-current={page === p ? "page" : undefined}
                className={cn("flex h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium text-slate-700 hover:bg-brand-softer", page === p && "bg-brand-soft text-brand-text")}>
                <p.icon className="size-4" aria-hidden />{p.label}</Link></li>)}
            </ul>
          </div>)}
        </nav>
        <div className="border-t p-3">
          <p className="truncate px-3 text-sm font-medium">{user.fullName}</p>
          <InstallButton variant="sidebar" />
          <button type="button" onClick={() => void signOut()} className="mt-1 flex h-10 w-full items-center gap-3 rounded-lg px-3 text-sm text-slate-600 hover:bg-slate-100"><LogOut className="size-4" aria-hidden />Sign out</button>
          <SidebarLegalLinks />
        </div>
      </aside>

      {/* Tablet: icon rail */}
      <aside className="sticky top-0 hidden h-dvh w-20 shrink-0 flex-col items-center border-r bg-surface py-3 md:flex lg:hidden" aria-label="Menu">
        <nav className="flex flex-1 flex-col gap-2">
          {mine.map(s => <Link key={s.key} href={s.pages[0].href} aria-current={section.key === s.key ? "true" : undefined}
            className={cn("flex w-16 flex-col items-center gap-1 rounded-xl py-2 text-[11px] font-medium text-slate-600 hover:bg-brand-softer", section.key === s.key && "bg-brand-soft text-brand-text")}>
            <s.icon className="size-5" aria-hidden />{s.label}</Link>)}
        </nav>
        <InstallButton variant="rail" />
        <button type="button" onClick={() => void signOut()} aria-label="Sign out" title="Sign out" className="flex size-12 items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100"><LogOut className="size-5" aria-hidden /></button>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Above the bottom tabs (z-40), so the alerts sheet inside it covers them. */}
        <header className="sticky top-0 z-50 border-b bg-surface lg:border-b-0 lg:bg-background">
          <div className="flex h-14 items-center justify-between gap-3 px-4 pt-[env(safe-area-inset-top)] sm:px-6 lg:h-16">
            {/* AREX × the center's logo, top left of the page at every size (not in the menu). The page's name is in the page. */}
            <div className="min-w-0 shrink-0">{lockup(38)}</div>
            <div className="flex shrink-0 items-center gap-1">
              <span className="md:hidden"><InstallButton variant="icon" /></span>
              <UpdateButton />
              {view && <button type="button" onClick={onChooseView} aria-label="Admin home" title="Admin home" className="flex size-11 items-center justify-center rounded-full text-slate-600 hover:bg-slate-100"><LayoutGrid className="size-5" aria-hidden /></button>}
              <AlertBell />
              {/* Phone and tablet: the profile (name, e-mail, legal pages, Sign out). On laptops they are in the sidebar. */}
              <span className="lg:hidden"><ProfileButton user={user} role={admin ? "Administrator" : org?.me.manages ? "Manager" : "Sales"} /></span>
            </div>
          </div>
          {/* Phone and tablet: this menu's pages as tabs */}
          <nav aria-label={section.label} className="flex gap-1 overflow-x-auto px-4 [scrollbar-width:none] sm:px-6 lg:hidden">
            {section.pages.map(p => <Link key={p.href} href={p.href} aria-current={page === p ? "page" : undefined}
              className={cn("relative flex h-11 items-center px-3 text-sm font-medium text-slate-500", page === p && "text-brand-text")}>
              {p.label}{page === p && <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-brand" aria-hidden />}</Link>)}
          </nav>
        </header>

        <div className={cn("flex-1", bottomTabs && "pb-[calc(4.5rem+env(safe-area-inset-bottom))] md:pb-0")}>
          {/* The page's name, in the page (not beside the logo): the section above it, the page in the serif. Meta Ads
              draws its own, with the center and a refresh button beside it. */}
          {section.key !== "meta" && <div className="mx-auto w-full max-w-6xl px-4 pt-5 sm:px-6 lg:pt-8">
            <p className="flex items-center gap-1.5 text-xs font-bold tracking-[0.18em] text-brand-text uppercase"><section.icon className="size-4" aria-hidden />{section.label}</p>
            <h1 className="mt-1 font-serif text-4xl text-ink sm:text-5xl">{page?.label ?? section.label}</h1>
          </div>}
          {children}
        </div>
      </div>

      <InstallBanner aboveTabs={bottomTabs} />
      {/* Update call outcome: opens after Call or WhatsApp on any screen, and again if the phone reloaded the app. */}
      <OutcomeHost />

      {/* Phone: the two menus at the bottom */}
      {bottomTabs && <nav aria-label="Menu" className="fixed inset-x-0 bottom-0 z-40 flex border-t bg-surface pb-[env(safe-area-inset-bottom)] md:hidden">
        {mine.map(s => <Link key={s.key} href={s.pages[0].href} aria-current={section.key === s.key ? "true" : undefined}
          className={cn("flex h-16 flex-1 flex-col items-center justify-center gap-1 text-xs font-medium text-slate-500", section.key === s.key && "text-brand-text")}>
          <s.icon className="size-6" aria-hidden />{s.label}</Link>)}
      </nav>}
    </div>
  </PulseContext.Provider>;
}

/** The enquiry an alert asked the call queue to open, kept here while the app moves to that page. */
let requestedEnquiry: string | null = null;
export const requestEnquiry = (id: string) => { requestedEnquiry = id; };
export const requestedEnquiryId = () => requestedEnquiry;
export const forgetRequestedEnquiry = () => { requestedEnquiry = null; };
