import { loginCodeMinutes } from "@/lib/login";

/** Codes are e-mailed once Resend is set up (RESEND_API_KEY and EMAIL_FROM). */
export const emailReady = () => Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM);

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export async function sendEmail(email: { id: string; to: string; subject: string; text: string; html: string }) {
  const from = process.env.EMAIL_FROM_NAME ? `${process.env.EMAIL_FROM_NAME} <${process.env.EMAIL_FROM}>` : process.env.EMAIL_FROM!;
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json", "Idempotency-Key": email.id },
      body: JSON.stringify({ from, to: [email.to], subject: email.subject, text: email.text, html: email.html }),
    });
    const payload = await response.json().catch(() => ({})) as { id?: string; message?: string };
    return response.ok && payload.id ? { ok: true as const } : { ok: false as const, status: response.status, error: payload.message || `Resend responded ${response.status}.` };
  } catch (error) {
    return { ok: false as const, status: 0, error: error instanceof Error ? error.message : "Could not reach Resend." };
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
