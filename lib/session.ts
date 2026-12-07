import { and, eq, gt } from "drizzle-orm";
import { getDb } from "@/db";
import { sessions, users } from "@/db/schema";
import { sessionCookieName } from "@/lib/login";

export class AppError extends Error { constructor(message: string, public status = 400) { super(message); } }

export async function tokenHash(token: string) {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token))), b => b.toString(16).padStart(2, "0")).join("");
}

export const cookieValue = (request: Request, name: string) =>
  request.headers.get("cookie")?.split(";").map(s => s.trim()).find(s => s.startsWith(`${name}=`))?.slice(name.length + 1);

/**
 * The signed-in person for an API request, or a 401. Call it at the top of every route that needs a signed-in user.
 * Someone whose password was chosen by someone else (new staff, a reset) gets a 403 everywhere until they choose their
 * own: only the session check and the password change pass `{ passwordChange: true }`.
 */
export async function userFor(request: Request, { passwordChange = false }: { passwordChange?: boolean } = {}) {
  const token = cookieValue(request, sessionCookieName);
  if (!token) throw new AppError("Sign in to continue.", 401);
  const [row] = await getDb().select({
    user: { id: users.id, fullName: users.fullName, email: users.email, role: users.role, passwordChangedAt: users.passwordChangedAt, institutionId: users.institutionId, mustChangePassword: users.mustChangePassword },
    session: { passwordChangedAt: sessions.passwordChangedAt, viewInstitutionId: sessions.viewInstitutionId, viewCenterId: sessions.viewCenterId, viewChosen: sessions.viewChosen },
  }).from(sessions).innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.tokenHash, await tokenHash(token)), gt(sessions.expiresAt, new Date().toISOString()), eq(users.active, true))).limit(1);
  // A changed password ends every session made before it.
  if (!row || row.session.passwordChangedAt !== row.user.passwordChangedAt) throw new AppError("Your session expired. Sign in again.", 401);
  if (row.user.mustChangePassword && !passwordChange) throw new AppError("Choose your own password first.", 403);
  // An administrator's chosen institution and center (design option C); null for everyone else, whose own centers
  // already decide what they see. institutionId null with chosen true: all institutions.
  const view = row.user.role === "admin"
    ? { chosen: row.session.viewChosen, institutionId: row.session.viewInstitutionId, centerId: row.session.viewCenterId }
    : null;
  return { ...row.user, view };
}
export type AdminView = { chosen: boolean; institutionId: string | null; centerId: string | null };
export type SignedInUser = Awaited<ReturnType<typeof userFor>>;

export async function adminFor(request: Request) {
  const user = await userFor(request);
  if (user.role !== "admin") throw new AppError("Only an administrator can do this.", 403);
  return user;
}

/** Turns a thrown error into a JSON answer. Unexpected errors get a short reference that also appears in the logs. */
export function apiError(error: unknown) {
  // `field` names the form field a message belongs under, so the screen can show it there.
  if (error instanceof AppError) return Response.json({ error: error.message, ...("field" in error ? { field: (error as AppError & { field: string }).field } : {}) }, { status: error.status });
  if (error && typeof error === "object" && "issues" in error) {
    const issue = (error as { issues: Array<{ message: string; path?: PropertyKey[] }> }).issues[0];
    return Response.json({ error: issue?.message ?? "Check the details.", field: issue?.path?.[0] }, { status: 400 });
  }
  const reference = `E-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  // Only the error's name and code are logged: a database error can carry the values of the query.
  const { name, code } = (error ?? {}) as { name?: string; code?: string };
  console.error(`[${reference}] Request failed`, name ?? "Error", code ?? "");
  return Response.json({ error: `Something went wrong. Try again, or quote ${reference}.`, reference }, { status: 500 });
}
