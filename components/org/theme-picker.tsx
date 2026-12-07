"use client";
import { useEffect, useState } from "react";
import { Check, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { LogoTile } from "@/components/brand-logo";
import { applyTheme, themeForLogo } from "@/components/theme";
import { errorText, orgSave } from "@/components/org/shared";
import { themes, type ThemeKey } from "@/lib/themes";
import { cn } from "@/lib/utils";

/**
 * Center settings → Theme (design option C): the theme that matches the center's logo, suggested from the logo this
 * device already has, then every theme as a swatch. The choice previews on the whole app straight away; Save keeps it
 * for everyone at the center. Leaving without saving puts the saved theme back.
 */
export function ThemePicker({ centerId, centerName, saved, logo, onSaved }: { centerId: string; centerName: string; saved: ThemeKey; logo: string | null; onSaved: () => void }) {
  const [picked, setPicked] = useState<ThemeKey>(saved);
  const [match, setMatch] = useState<ThemeKey | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { let on = true; if (logo) void themeForLogo(logo).then(t => { if (on) setMatch(t); }); return () => { on = false; }; }, [logo]);
  // Preview on the whole app while a different theme is picked; otherwise, and on leaving, the app's own theme (AppShell
  // listens), which may belong to another center than this one.
  useEffect(() => { if (picked === saved) window.dispatchEvent(new Event("theme-restore")); else applyTheme(picked); }, [picked, saved]);
  useEffect(() => () => { window.dispatchEvent(new Event("theme-restore")); }, []);

  const save = async (theme: ThemeKey) => {
    setBusy(true);
    try { await orgSave({ action: "theme", centerId, theme }); toast.success(`${centerName} is now ${themes.find(t => t.key === theme)?.label}`); onSaved(); }
    catch (e) { toast.error(errorText(e)); }
    finally { setBusy(false); }
  };
  const label = (key: ThemeKey) => themes.find(t => t.key === key)!.label;

  return <section aria-labelledby="theme-title" className="max-w-3xl rounded-2xl border bg-surface p-4 sm:p-5">
    <h3 id="theme-title" className="text-lg font-bold">Theme</h3>
    <p className="text-sm text-slate-600">Pick the colour closest to your logo. Everyone working at {centerName} sees the app in it.</p>

    {match && <div className="mt-4 flex flex-wrap items-center gap-3 rounded-2xl border border-brand-line bg-brand-softer p-3">
      <LogoTile src={logo} size={48} />
      <div className="min-w-0 flex-1 basis-40">
        <p className="flex items-center gap-1.5 font-semibold"><Sparkles className="size-4 text-brand-text" aria-hidden />Matches your logo</p>
        <p className="text-sm text-slate-600">{label(match)}{match === saved && " · in use"}</p>
      </div>
      {match !== saved && <Button className="h-11 w-full rounded-full sm:w-auto" disabled={busy} onClick={() => { setPicked(match); void save(match); }}>Use {label(match)}</Button>}
    </div>}

    <p className="mt-5 text-xs font-semibold tracking-wide text-slate-500 uppercase">{match ? "Or choose" : "Choose"}</p>
    <div role="radiogroup" aria-label="Theme" className="mt-2 grid grid-cols-4 gap-x-2 gap-y-3 sm:grid-cols-8">
      {themes.map(t => {
        const on = picked === t.key;
        return <button key={t.key} type="button" role="radio" aria-checked={on} onClick={() => setPicked(t.key)}
          className="flex min-h-11 flex-col items-center gap-1.5 rounded-xl py-1 text-xs font-medium text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40">
          <span style={{ background: t.swatch, ["--tw-ring-color" as string]: t.swatch }} className={cn("flex size-11 items-center justify-center rounded-full text-white", on && "ring-2 ring-offset-2 ring-offset-surface")}>
            {on && <Check className="size-5" aria-hidden />}</span>
          <span className={cn(on && "font-semibold text-slate-900")}>{t.label}</span>
        </button>;
      })}
    </div>

    {/* What the choice looks like: the app around this box has already turned that colour. */}
    <div className="mt-5 rounded-2xl border border-brand-line bg-brand-softer p-3" aria-hidden>
      <div className="flex gap-1.5 text-sm"><span className="rounded-full bg-brand-soft px-3 py-1 font-semibold text-brand-text">Call queue</span><span className="px-3 py-1 text-slate-500">Report</span></div>
      <span className="mt-3 inline-flex h-9 items-center rounded-full bg-brand px-4 text-sm font-semibold text-white">+ New enquiry</span>
    </div>

    <div className="mt-5 flex flex-wrap items-center gap-3">
      <Button className="h-11 w-full rounded-full sm:w-auto sm:px-6" disabled={busy || picked === saved} onClick={() => void save(picked)}>{busy ? "Saving…" : "Save theme"}</Button>
      {picked !== saved && <Button variant="ghost" className="h-11 rounded-full" disabled={busy} onClick={() => setPicked(saved)}>Undo</Button>}
    </div>
  </section>;
}
