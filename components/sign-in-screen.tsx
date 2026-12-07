"use client";
import { FormEvent, useEffect, useState, useSyncExternalStore } from "react";
import { ArrowLeft, Eye, EyeOff, FlaskConical, Mail } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import { sessionChanged } from "@/components/use-session";
import { legalPages, siteName } from "@/lib/site";
import { loginCodeLength, trustedDeviceDays, type LoginStep } from "@/lib/login";

type Challenge = Extract<LoginStep, { signedIn: false }>;
type SignInInfo = { testMode: boolean; code?: string };

async function post<T>(url: string, body: unknown, method = "POST") {
  const response = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const payload = await response.json().catch(() => ({})) as T & { error?: string };
  if (!response.ok) throw Object.assign(new Error(payload.error ?? "Unable to sign in."), { status: response.status });
  return payload;
}
const noSubscription = () => () => undefined;
const notice = "-mt-1 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900";
const problem = "rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800";

/** The whole screen until someone signs in: e-mail and password, then the code sent to their e-mail. Design: docs/sign-in-design.md. */
export function SignInScreen({ notice: endedNotice }: { notice?: string } = {}) {
  const [info, setInfo] = useState<SignInInfo | null>(null);
  const [email, setEmail] = useState(""); const [password, setPassword] = useState("");
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  // The session lives in a cookie; a browser that refuses cookies can never stay signed in.
  const cookiesBlocked = useSyncExternalStore(noSubscription, () => !navigator.cookieEnabled, () => false);

  useEffect(() => {
    fetch("/api/session/sign-in-info", { cache: "no-store" }).then(r => r.ok ? r.json() as Promise<SignInInfo> : null).then(setInfo).catch(() => setInfo(null));
  }, []);

  async function submitPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      const step = await post<LoginStep>("/api/session", { email, password });
      if (step.signedIn) { sessionChanged(); return; }
      setChallenge(step);
    } catch (submitError) { setError(submitError instanceof Error ? submitError.message : "Unable to sign in."); } finally { setBusy(false); }
  }

  // Follows the device's dark mode; the card itself stays light so the logo always shows on white.
  return <main className="theme-auto sign-in-backdrop flex min-h-dvh flex-col text-slate-950">
    <div className="flex flex-1 items-center justify-center px-6 py-10 sm:py-16">
      <div className="w-full max-w-[400px] space-y-5">
        <section className="theme-light rounded-3xl bg-surface p-6 text-slate-950 shadow-[0_0_0_1px_rgba(15,37,87,0.08),0_20px_50px_rgba(15,37,87,0.12)] sm:p-7">
          {/* Design A: the full AREX logo on top, then the heading. */}
          <img src="/brand/logo-full.png" alt={siteName} width={480} height={210} className="mx-auto mt-1 mb-6 h-auto w-40 sm:w-44" />
          <p className="mb-4 font-display text-[22px] leading-tight font-bold tracking-tight">Sign in</p>
          {challenge
            ? <CodeStep challenge={challenge} onChallenge={setChallenge} onBack={() => { setChallenge(null); setPassword(""); setError(""); }} />
            : <form onSubmit={event => void submitPassword(event)} className="space-y-4">
              <h1 className="sr-only">Sign in</h1>
              {cookiesBlocked && <p role="alert" className={notice}>This browser is blocking cookies, so it can&apos;t keep you signed in. Allow cookies for this site, or use a normal (not private) window.</p>}
              {endedNotice && <p role="alert" className={notice}>{endedNotice}</p>}
              <p className="-mt-2 text-sm text-slate-500">Use the e-mail and password from your profile.</p>
              <label className="grid gap-1.5 text-sm font-medium">E-mail<Input name="email" type="email" autoComplete="username" value={email} onChange={event => setEmail(event.target.value)} required autoFocus className="h-11 text-base sm:text-sm" /></label>
              <PasswordField value={password} onChange={setPassword} />
              {error && <p role="alert" className={problem}>{error}</p>}
              <Button type="submit" className="h-11 w-full rounded-xl text-[15px] font-semibold" disabled={busy}>{busy ? "Checking…" : "Continue"}</Button>
              <p className="flex items-center justify-center gap-1.5 text-xs text-slate-500"><Mail className="size-3.5" aria-hidden /> Next, we send a code to your e-mail.</p>
            </form>}
        </section>
        {info?.testMode && <TestDetails code={info.code ?? ""} />}
      </div>
    </div>
    {legalPages.length > 0 && <footer className="flex flex-wrap justify-center gap-x-4 gap-y-1 px-4 pb-6 text-xs text-slate-500">{legalPages.map(page => <a key={page.href} href={page.href} target="_blank" rel="noopener" className="hover:text-slate-800 hover:underline">{page.label}</a>)}</footer>}
  </main>;
}

/** The password box with a button to show what was typed. */
function PasswordField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const [shown, setShown] = useState(false);
  return <label className="grid gap-1.5 text-sm font-medium">Password
    <span className="relative">
      <Input name="password" type={shown ? "text" : "password"} autoComplete="current-password" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={value} onChange={event => onChange(event.target.value)} required className="h-11 pr-11 text-base sm:text-sm" />
      <button type="button" onClick={() => setShown(!shown)} aria-label={shown ? "Hide password" : "Show password"} aria-pressed={shown} className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-md text-slate-500 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40">
        {shown ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
      </button>
    </span>
  </label>;
}

function CodeStep({ challenge, onChallenge, onBack }: { challenge: Challenge; onChallenge: (challenge: Challenge) => void; onBack: () => void }) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState<"" | "verify" | "resend">(""); const [error, setError] = useState("");
  const [wait, setWait] = useState(challenge.resendIn);
  useEffect(() => {
    const started = Date.now(); const initial = challenge.resendIn;
    const timer = window.setInterval(() => { const left = Math.max(0, initial - Math.floor((Date.now() - started) / 1000)); setWait(left); if (!left) window.clearInterval(timer); }, 1000);
    return () => window.clearInterval(timer);
  }, [challenge]);

  async function verify(value = code) {
    if (value.length !== loginCodeLength || busy) return;
    setBusy("verify"); setError("");
    try { await post("/api/session/code", { challengeId: challenge.challengeId, code: value }); sessionChanged(); }
    catch (verifyError) {
      // 410: this sign-in has ended (too many wrong codes, used, or the account was switched off): start again.
      if ((verifyError as { status?: number }).status === 410) { toast.error(verifyError instanceof Error ? verifyError.message : "Sign in again."); onBack(); return; }
      setError(verifyError instanceof Error ? verifyError.message : "Unable to check the code."); setCode("");
    } finally { setBusy(""); }
  }
  async function resend() {
    setBusy("resend"); setError("");
    try { onChallenge(await post<Challenge>("/api/session/code", { challengeId: challenge.challengeId }, "PUT")); setCode(""); toast.success("A new code is on its way."); }
    catch (resendError) {
      if ((resendError as { status?: number }).status === 410) { onBack(); return; }
      setError(resendError instanceof Error ? resendError.message : "Unable to send a new code.");
    } finally { setBusy(""); }
  }

  return <form onSubmit={event => { event.preventDefault(); void verify(); }} className="space-y-5">
    <div><h1 className="text-lg font-bold">Enter the e-mail code</h1><p className="mt-1 text-sm text-slate-500">{challenge.testMode ? <>Test mode: nothing was sent. Use the test code below.</> : <>We sent a 6-digit code by e-mail to <span className="font-medium text-slate-800">{challenge.sentTo}</span>. It works for {challenge.expiresInMinutes} minutes. If it is not in your inbox, check the spam folder.</>}</p></div>
    {/* Six boxes; typing or pasting the sixth digit signs in straight away. autoComplete fills it from the e-mail on phones. */}
    <div className="flex justify-center"><InputOTP maxLength={loginCodeLength} value={code} onChange={value => { setCode(value); if (value.length === loginCodeLength) void verify(value); }} autoFocus inputMode="numeric" pattern="^[0-9]*$" autoComplete="one-time-code" aria-label="Sign-in code">
      <InputOTPGroup>{Array.from({ length: loginCodeLength }, (_, index) => <InputOTPSlot key={index} index={index} className="size-11 text-lg" />)}</InputOTPGroup>
    </InputOTP></div>
    <p className="text-xs text-slate-500">This device will be trusted for {trustedDeviceDays} days, so you will not need a code here. If someone else signs in on it, you will need a code again.</p>
    {error && <p role="alert" className={problem}>{error}</p>}
    <Button type="submit" className="h-11 w-full rounded-xl text-[15px] font-semibold" disabled={busy !== "" || code.length !== loginCodeLength}>{busy === "verify" ? "Signing in…" : "Sign in"}</Button>
    <div className="flex items-center justify-between gap-2 text-sm">
      <Button variant="ghost" size="sm" onClick={onBack} disabled={busy !== ""}><ArrowLeft /> Back</Button>
      <Button variant="link" size="sm" onClick={() => void resend()} disabled={busy !== "" || wait > 0}>{busy === "resend" ? "Sending…" : wait > 0 ? `Send a new code in ${wait}s` : "Send a new code"}</Button>
    </div>
    {!challenge.testMode && <p className="text-xs text-slate-500">No code? Codes can take a minute to arrive, and some land in the spam folder. If a new code doesn&apos;t come either, ask an administrator to check the e-mail address on your profile.</p>}
  </form>;
}

/** Shown only while sign-in codes are in test mode (never on the live site once launched). */
function TestDetails({ code }: { code: string }) {
  return <section aria-labelledby="test-details" className="rounded-2xl border border-amber-300 bg-amber-50/70 p-5 text-sm text-amber-950">
    <h2 id="test-details" className="flex items-center gap-2 font-bold"><FlaskConical className="size-4" aria-hidden /> Test sign-in details</h2>
    <p className="mt-1 text-xs text-amber-900/80">Shown only while sign-in codes are in test mode. No code is sent.</p>
    <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
      <dt className="text-amber-900/80">Sign-in code</dt><dd className="font-mono font-semibold">{code}</dd>
    </dl>
  </section>;
}
