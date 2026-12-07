import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { sessions, users } from "@/db/schema";
import { createSession } from "@/lib/login-server";
import { hashPassword, passwordMatches } from "@/lib/passwords";
import { AppError, apiError, userFor } from "@/lib/session";

const input = z.object({
  current: z.string().min(1, "Enter your current password.").max(128),
  next: z.string().min(12, "Use at least 12 characters.").max(128),
});

// Choosing your own password (required after someone else set it). Every other session and trusted browser of this
// person ends; this browser gets a fresh session, so the person carries on.
export async function POST(request: Request) {
  try {
    const user = await userFor(request, { passwordChange: true });
    const { current, next } = input.parse(await request.json());
    if (current === next) throw new AppError("Choose a password different from the current one.", 400);
    const db = getDb();
    const [row] = await db.select({ hash: users.passwordHash }).from(users).where(eq(users.id, user.id)).limit(1);
    if (!row?.hash || !(await passwordMatches(current, row.hash))) throw new AppError("Your current password is not correct.", 400);
    const changedAt = new Date().toISOString();
    const [person] = await db.update(users).set({ passwordHash: await hashPassword(next), passwordChangedAt: changedAt, mustChangePassword: false })
      .where(and(eq(users.id, user.id), eq(users.passwordHash, row.hash)))
      .returning({ id: users.id, fullName: users.fullName, email: users.email, active: users.active, passwordHash: users.passwordHash, passwordChangedAt: users.passwordChangedAt });
    if (!person) throw new AppError("Your password was just changed somewhere else. Sign in again.", 409);
    await db.delete(sessions).where(eq(sessions.userId, user.id));
    return createSession(db, request, person);
  } catch (e) { return apiError(e); }
}
