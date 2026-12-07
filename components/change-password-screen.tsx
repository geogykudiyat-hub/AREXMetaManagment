"use client";
import { useState } from "react";
import { BrandMark } from "@/components/brand-logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { sessionChanged, signOut, type SessionUser } from "@/components/use-session";
import { siteName } from "@/lib/site";

/** Shown instead of the app until someone whose password was set by another person chooses their own. */
export function ChangePasswordScreen({ user }: { user: SessionUser }) {
  const [current, setCurrent] = useState(""); const [next, setNext] = useState(""); const [repeat, setRepeat] = useState("");
  const [busy, setBusy] = useState(false); const [problem, setProblem] = useState("");
  return <main className="theme-auto sign-in-backdrop flex min-h-dvh items-center justify-center p-4">
    <div className="theme-light w-full max-w-md rounded-3xl bg-surface p-6 shadow-xl sm:p-8">
      <BrandMark name={siteName} size={28} />
      <h1 className="mt-6 text-2xl font-bold tracking-tight">Choose your password</h1>
      <p className="mt-1 text-sm text-slate-600">Hi {user.fullName.split(" ")[0]}. Your password was set by someone else, so choose your own before you go on.</p>
      <form className="mt-5 space-y-4" onSubmit={async event => {
        event.preventDefault();
        if (next.length < 12) { setProblem("Use at least 12 characters."); return; }
        if (next !== repeat) { setProblem("The two new passwords don't match."); return; }
        setBusy(true); setProblem("");
        try {
          const response = await fetch("/api/session/password", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ current, next }) });
          const payload = await response.json().catch(() => ({})) as { error?: string };
          if (!response.ok) throw new Error(payload.error ?? "Couldn't change the password. Try again.");
          sessionChanged();
        } catch (e) { setProblem(e instanceof Error ? e.message : "Couldn't change the password."); setBusy(false); }
      }}>
        <input type="email" autoComplete="username" value={user.email} readOnly hidden />
        <label className="grid gap-1.5 text-sm font-medium">Temporary password<Input type="password" autoComplete="current-password" required autoFocus value={current} onChange={e => { setCurrent(e.target.value); setProblem(""); }} className="h-11 text-base sm:text-sm" /></label>
        <label className="grid gap-1.5 text-sm font-medium">New password <span className="text-xs font-normal text-slate-500">At least 12 characters</span><Input type="password" autoComplete="new-password" required minLength={12} maxLength={128} value={next} onChange={e => { setNext(e.target.value); setProblem(""); }} className="h-11 text-base sm:text-sm" /></label>
        <label className="grid gap-1.5 text-sm font-medium">New password again<Input type="password" autoComplete="new-password" required maxLength={128} value={repeat} onChange={e => { setRepeat(e.target.value); setProblem(""); }} className="h-11 text-base sm:text-sm" /></label>
        {problem && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">{problem}</p>}
        <Button type="submit" disabled={busy} className="h-11 w-full rounded-xl text-[15px] font-semibold">{busy ? "Saving…" : "Save and continue"}</Button>
        <Button variant="ghost" className="h-11 w-full rounded-xl" onClick={() => void signOut()}>Sign out</Button>
      </form>
    </div>
  </main>;
}
