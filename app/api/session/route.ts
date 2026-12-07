import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { sessions } from "@/db/schema";
import { sessionCookieName } from "@/lib/login";
import { apiError, cookieValue, tokenHash, userFor } from "@/lib/session";
import { checkPassword, clearedSessionCookie, createSession, sessionExpiry, startChallenge, trustedDevice } from "@/lib/login-server";

// The signed-in person and when the session ends. `?active=1` comes from someone using the screen and extends it.
export async function GET(request: Request) {
  try {
    const user = await userFor(request, { passwordChange: true });
    const { expiresAt, cookie } = await sessionExpiry(getDb(), request, new URL(request.url).searchParams.has("active"));
    return Response.json({ user: { id: user.id, fullName: user.fullName, email: user.email, role: user.role, mustChangePassword: user.mustChangePassword, ...(user.view ? { view: user.view } : {}) }, expiresAt }, cookie ? { headers: { "Set-Cookie": cookie } } : undefined);
  } catch (e) { return apiError(e); }
}

// Step 1: e-mail and password. A remembered browser is signed in straight away; otherwise the code step opens.
export async function POST(request: Request) {
  try {
    const input = z.object({ email: z.string().trim().email("Enter a valid e-mail."), password: z.string().min(1, "Enter your password.").max(128) }).parse(await request.json());
    const db = getDb();
    const person = await checkPassword(db, request, input.email, input.password);
    if (await trustedDevice(db, request, person)) return createSession(db, request, person);
    return Response.json(await startChallenge(db, person));
  } catch (e) { return apiError(e); }
}

// Sign out. The cookie is cleared even if the database cannot be reached, so a shared device is never left signed in.
export async function DELETE(request: Request) {
  const token = cookieValue(request, sessionCookieName);
  try { if (token) await getDb().delete(sessions).where(eq(sessions.tokenHash, await tokenHash(token))); }
  catch { console.error("Session could not be removed at sign-out"); }
  return Response.json({ signedOut: true }, { headers: { "Set-Cookie": clearedSessionCookie } });
}
