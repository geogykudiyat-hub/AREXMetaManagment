import { loginCodeMinutes } from "@/lib/login";

/** Codes are e-mailed once Resend is set up (RESEND_API_KEY and EMAIL_FROM). */
export const emailReady = () => Boolean(setting("RESEND_API_KEY") && setting("EMAIL_FROM"));

/** Forgives the usual copy-paste slips in Vercel: spaces, line breaks and wrapping quotes around a value. */
const setting = (name: string) => (process.env[name] ?? "").trim().replace(/^(["'])(.*)\1$/, "$2").trim();

/** "Name <a@b.com>" whether EMAIL_FROM is a bare address or already carries a name. */
function sender() {
  const from = setting("EMAIL_FROM"), name = setting("EMAIL_FROM_NAME");
  if (from.includes("<") || !name) return from;
  return `${name.replace(/[<>"]/g, "")} <${from}>`;
}

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export async function sendEmail(email: { id: string; to: string; subject: string; text: string; html: string }) {
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${setting("RESEND_API_KEY")}`, "Content-Type": "application/json", "Idempotency-Key": email.id },
      body: JSON.stringify({ from: sender(), to: [email.to], subject: email.subject, text: email.text, html: email.html }),
    });
    const payload = await response.json().catch(() => ({})) as { id?: string; name?: string; message?: string };
    // `name` is Resend's error code (e.g. validation_error): safe to log, unlike `message`, which can hold addresses.
    return response.ok && payload.id ? { ok: true as const } : { ok: false as const, status: response.status, code: payload.name || "unknown", error: payload.message || `Resend responded ${response.status}.` };
  } catch (error) {
    return { ok: false as const, status: 0, code: "network", error: error instanceof Error ? error.message : "Could not reach Resend." };
  }
}

export function signInCodeEmail({ name, code }: { name: string; code: string }) {
  const app = process.env.EMAIL_FROM_NAME || "AREX Meta Management";
  const subject = `${code} is your ${app} sign-in code`;
  const text = `Hello ${name},\n\nYour sign-in code is ${code}. It works for ${loginCodeMinutes} minutes.\n\nIf you did not try to sign in, change your password and tell your administrator.`;
  const html = `<div style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;max-width:480px;margin:0 auto;padding:24px;color:#0f172a">
<p style="margin:0 0 16px">Hello ${escapeHtml(name)},</p>
<p style="margin:0 0 8px">Your ${escapeHtml(app)} sign-in code:</p>
<p style="font-size:32px;font-weight:700;letter-spacing:8px;margin:0 0 16px">${code}</p>
<p style="margin:0 0 16px;color:#475569">It works for ${loginCodeMinutes} minutes.</p>
<p style="margin:0;color:#64748b;font-size:13px">If you did not try to sign in, change your password and tell your administrator.</p></div>`;
  return { subject, text, html };
}
