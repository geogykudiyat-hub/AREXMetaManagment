import { and, count, eq, gt, gte, isNull, lt, lte, ne, sql } from "drizzle-orm";
import type { getDb } from "@/db";
import { loginChallenges, sessions, signInAttempts, trustedDevices, users } from "@/db/schema";
import { hashPassword, needsRehash, passwordMatches } from "@/lib/passwords";
import { emailReady, sendEmail, signInCodeEmail } from "@/lib/email";
import { AppError, cookieValue, tokenHash } from "@/lib/session";
import {
  addressMaxFailures, deviceCookieName, loginChallengeWindowMinutes, loginCodeMinutes, loginMaxAttempts, loginMaxChallenges, loginMaxSends,
  loginResendSeconds, maskEmail, passwordLockMinutes, passwordMaxFailures, randomLoginCode, resendWait, sessionCookieName, sessionHours,
  testLoginCode, testSignInAllowed, trustedDeviceDays, type LoginStep,
} from "@/lib/login";

type Db = ReturnType<typeof getDb>;
// Only the columns sign-in needs leave the database (less egress, and no unneeded data in memory).
const signInColumns = { id: users.id, fullName: users.fullName, email: users.email, active: users.active, passwordHash: users.passwordHash, passwordChangedAt: users.passwordChangedAt };
type User = Pick<typeof users.$inferSelect, keyof typeof signInColumns>;

const minute = 60_000;
const secure = (request: Request) => new URL(request.url).protocol === "https:" ? "; Secure" : "";
const randomToken = () => crypto.randomUUID() + crypto.randomUUID();

/**
 * Test mode: no code is sent and 123456 works. Only where testSignInAllowed() permits it, and there while Resend is not
 * set up (or SIGN_IN_TEST_MODE=1). SIGN_IN_TEST_MODE=0 sends real codes on your computer.
 */
export function loginTestMode() {
  if (!testSignInAllowed()) return false;
  if (process.env.SIGN_IN_TEST_MODE === "1") return true;
  if (process.env.SIGN_IN_TEST_MODE === "0") return false;
  return !emailReady();
}

// Checked in place of a real hash for an unknown or inactive e-mail, so the answer takes as long either way and does not
// reveal which e-mails have an account.
let dummyHash: Promise<string> | undefined;

/** Step 1. Records the attempt first, so parallel guesses cannot slip past the limits, then checks the password. */
export async function checkPassword(db: Db, request: Request, email: string, password: string) {
  email = email.toLowerCase();
  const emailHash = await tokenHash(`email:${email}`);
  const address = request.headers.get("x-real-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  const addressHash = await tokenHash(`address:${address}`);
  const now = new Date(); const since = new Date(now.getTime() - passwordLockMinutes * minute).toISOString();
  await db.insert(signInAttempts).values({ emailHash, addressHash, createdAt: now.toISOString() });
  const [[byEmail], [byAddress]] = await Promise.all([
    db.select({ total: count() }).from(signInAttempts).where(and(eq(signInAttempts.emailHash, emailHash), gte(signInAttempts.createdAt, since))),
    db.select({ total: count() }).from(signInAttempts).where(and(eq(signInAttempts.addressHash, addressHash), gte(signInAttempts.createdAt, since))),
  ]);
  if (byEmail.total > passwordMaxFailures || byAddress.total > addressMaxFailures) throw new AppError(`Too many unsuccessful sign-in attempts. Wait ${passwordLockMinutes} minutes and try again.`, 429);
  const [person] = await db.select(signInColumns).from(users).where(eq(users.email, email)).limit(1);
  const stored = person?.active && person.passwordHash ? person.passwordHash : await (dummyHash ??= hashPassword(crypto.randomUUID()));
  const match = await passwordMatches(password, stored);
  if (match === null) throw new AppError("This account's password needs resetting before it can sign in.", 401);
  if (!match || !person?.active || !person.passwordHash) throw new AppError("E-mail or password is incorrect.", 401);
  await db.delete(signInAttempts).where(eq(signInAttempts.emailHash, emailHash));
  // Upgrades an older, weaker hash of the same password. passwordChangedAt stays, so sessions stay valid.
  if (needsRehash(person.passwordHash)) {
    const passwordHash = await hashPassword(password);
    await db.update(users).set({ passwordHash }).where(and(eq(users.id, person.id), eq(users.passwordHash, person.passwordHash)));
    return { ...person, passwordHash };
  }
  return person;
}

/** Removes sign-in records nobody can use any more. Run daily by /api/cron. */
export async function purgeExpiredSignIns(db: Db) {
  const now = new Date().toISOString(); const dayAgo = new Date(Date.now() - 86_400_000).toISOString();
  await db.delete(sessions).where(lt(sessions.expiresAt, now));
  await db.delete(trustedDevices).where(lt(trustedDevices.expiresAt, now));
  await db.delete(loginChallenges).where(lt(loginChallenges.createdAt, dayAgo));
  await db.delete(signInAttempts).where(lt(signInAttempts.createdAt, dayAgo));
  return { ok: true };
}

async function deliverCode(person: User, recipient: string) {
  const testMode = loginTestMode();
  if (testMode) return { code: testLoginCode, testMode };
  if (!emailReady()) throw new AppError("Sign-in codes by e-mail are not set up yet. Ask an administrator.", 503);
  const code = randomLoginCode();
  const sent = await sendEmail({ id: crypto.randomUUID(), to: recipient, ...signInCodeEmail({ name: person.fullName, code }) });
  if (!sent.ok) {
    // Only the status is logged: Resend's message can contain the recipient's address.
    console.error("E-mail sign-in code was not sent", sent.status, sent.code);
    throw new AppError("The sign-in code could not be e-mailed. Try again in a minute.", 502);
  }
  return { code, testMode };
}

const sessionCookie = (request: Request, token: string) => `${sessionCookieName}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${sessionHours * 3600}${secure(request)}`;
export const clearedSessionCookie = `${sessionCookieName}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`;

/**
 * When this browser's session ends. `active` means someone is using the screen, so the session runs another
 * sessionHours from now and the cookie is renewed. Requests the app makes on its own never extend it.
 */
export async function sessionExpiry(db: Db, request: Request, active: boolean) {
  const token = cookieValue(request, sessionCookieName) ?? "";
  const live = and(eq(sessions.tokenHash, await tokenHash(token)), gt(sessions.expiresAt, new Date().toISOString()));
  if (!active) {
    const [row] = await db.select({ expiresAt: sessions.expiresAt }).from(sessions).where(live).limit(1);
    return { expiresAt: row?.expiresAt ?? null, cookie: null };
  }
  const [row] = await db.update(sessions).set({ expiresAt: new Date(Date.now() + sessionHours * 3600_000).toISOString() }).where(live).returning({ expiresAt: sessions.expiresAt });
  return { expiresAt: row?.expiresAt ?? null, cookie: row ? sessionCookie(request, token) : null };
}

export async function createSession(db: Db, request: Request, person: User, extraCookies: string[] = []) {
  const token = randomToken();
  await db.insert(sessions).values({ tokenHash: await tokenHash(token), userId: person.id, passwordChangedAt: person.passwordChangedAt, expiresAt: new Date(Date.now() + sessionHours * 3600_000).toISOString() });
  await db.update(users).set({ lastSignInAt: new Date().toISOString() }).where(eq(users.id, person.id));
  const headers = new Headers({ "Content-Type": "application/json" });
  headers.append("Set-Cookie", sessionCookie(request, token));
  for (const cookie of extraCookies) headers.append("Set-Cookie", cookie);
  return new Response(JSON.stringify({ signedIn: true } satisfies LoginStep), { headers });
}

/** A remembered browser skips the code while the password has not changed since. */
export async function trustedDevice(db: Db, request: Request, person: User) {
  const token = cookieValue(request, deviceCookieName);
  if (!token) return false;
  const [row] = await db.select({ passwordChangedAt: trustedDevices.passwordChangedAt }).from(trustedDevices).where(and(eq(trustedDevices.tokenHash, await tokenHash(token)), eq(trustedDevices.userId, person.id), gt(trustedDevices.expiresAt, new Date().toISOString()))).limit(1);
  return Boolean(row && row.passwordChangedAt === person.passwordChangedAt);
}

/** Trusts this browser after a verified code. One account per browser: when someone else signs in, the first needs a code again. */
export async function rememberDevice(db: Db, request: Request, person: User) {
  const token = cookieValue(request, deviceCookieName) || randomToken();
  const hash = await tokenHash(token); const expiresAt = new Date(Date.now() + trustedDeviceDays * 86_400_000).toISOString();
  await db.delete(trustedDevices).where(and(eq(trustedDevices.tokenHash, hash), ne(trustedDevices.userId, person.id)));
  await db.insert(trustedDevices).values({ tokenHash: hash, userId: person.id, expiresAt, passwordChangedAt: person.passwordChangedAt })
    .onConflictDoUpdate({ target: [trustedDevices.tokenHash, trustedDevices.userId], set: { expiresAt, passwordChangedAt: person.passwordChangedAt } });
  return `${deviceCookieName}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${trustedDeviceDays * 86_400}${secure(request)}`;
}

/** Opens the code step after a correct password. */
export async function startChallenge(db: Db, person: User): Promise<LoginStep> {
  const recipient = person.email;
  const id = randomToken(); const now = new Date();
  // The count and the new row are one step under a per-person lock, so parallel requests cannot exceed the limit.
  // The row is unusable (random code hash) until the code has been sent.
  await db.transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(${person.id})`);
    const since = new Date(now.getTime() - loginChallengeWindowMinutes * minute).toISOString();
    const [recent] = await tx.select({ total: count() }).from(loginChallenges).where(and(eq(loginChallenges.userId, person.id), gte(loginChallenges.createdAt, since)));
    if (recent.total >= loginMaxChallenges) throw new AppError(`Too many sign-in codes were requested. Wait ${loginChallengeWindowMinutes} minutes and try again.`, 429);
    await tx.insert(loginChallenges).values({ id, userId: person.id, codeHash: randomToken(), recipient, lastSentAt: now.toISOString(), expiresAt: new Date(now.getTime() + loginCodeMinutes * minute).toISOString(), createdAt: now.toISOString() });
  });
  const { code, testMode } = await deliverCode(person, recipient);
  await db.update(loginChallenges).set({ codeHash: await tokenHash(`${id}:${code}`) }).where(eq(loginChallenges.id, id));
  return { signedIn: false, challengeId: id, sentTo: maskEmail(recipient), testMode, resendIn: resendWait(now.toISOString()), expiresInMinutes: loginCodeMinutes };
}

async function openChallenge(db: Db, id: string) {
  const [row] = await db.select({ challenge: loginChallenges, person: signInColumns }).from(loginChallenges).innerJoin(users, eq(users.id, loginChallenges.userId)).where(eq(loginChallenges.id, id)).limit(1);
  if (!row || row.challenge.consumedAt || !row.person.active || row.challenge.attempts >= loginMaxAttempts) throw new AppError("This sign-in has ended. Enter your e-mail and password again.", 410);
  return row;
}

export async function resendChallenge(db: Db, id: string): Promise<LoginStep> {
  const { challenge, person } = await openChallenge(db, id);
  const wait = resendWait(challenge.lastSentAt);
  if (wait > 0) throw new AppError(`Wait ${wait} seconds before asking for another code.`, 429);
  if (challenge.sends >= loginMaxSends) throw new AppError("No more codes can be sent for this sign-in. Enter your e-mail and password again.", 429);
  // Claims the send in one conditional update, so two quick requests cannot both send.
  const now = new Date(); const readyBefore = new Date(now.getTime() - loginResendSeconds * 1000).toISOString();
  const claimed = await db.update(loginChallenges).set({ sends: sql`${loginChallenges.sends} + 1`, lastSentAt: now.toISOString() })
    .where(and(eq(loginChallenges.id, id), isNull(loginChallenges.consumedAt), lt(loginChallenges.sends, loginMaxSends), lte(loginChallenges.lastSentAt, readyBefore))).returning({ id: loginChallenges.id });
  if (!claimed.length) throw new AppError("A code was just sent. Wait a moment before asking for another.", 429);
  const { code, testMode } = await deliverCode(person, challenge.recipient);
  await db.update(loginChallenges).set({ codeHash: await tokenHash(`${id}:${code}`), expiresAt: new Date(now.getTime() + loginCodeMinutes * minute).toISOString() }).where(eq(loginChallenges.id, id));
  return { signedIn: false, challengeId: id, sentTo: maskEmail(challenge.recipient), testMode, resendIn: resendWait(now.toISOString()), expiresInMinutes: loginCodeMinutes };
}

/** Checks the code. Each try counts before the check, and a challenge can be used once. */
export async function verifyChallenge(db: Db, id: string, code: string) {
  const { challenge, person } = await openChallenge(db, id);
  if (Date.parse(challenge.expiresAt) < Date.now()) throw new AppError("This code has expired. Send a new code.", 400);
  const [counted] = await db.update(loginChallenges).set({ attempts: sql`${loginChallenges.attempts} + 1` })
    .where(and(eq(loginChallenges.id, id), isNull(loginChallenges.consumedAt), lt(loginChallenges.attempts, loginMaxAttempts))).returning({ attempts: loginChallenges.attempts });
  if (!counted) throw new AppError("This sign-in has ended. Enter your e-mail and password again.", 410);
  if (await tokenHash(`${id}:${code}`) !== challenge.codeHash) {
    const left = loginMaxAttempts - counted.attempts;
    throw new AppError(left > 0 ? `That code is not correct. ${left} ${left === 1 ? "try" : "tries"} left.` : "Too many wrong codes. Enter your e-mail and password again.", left > 0 ? 400 : 410);
  }
  const claimed = await db.update(loginChallenges).set({ consumedAt: new Date().toISOString() }).where(and(eq(loginChallenges.id, id), isNull(loginChallenges.consumedAt))).returning({ id: loginChallenges.id });
  if (!claimed.length) throw new AppError("This sign-in has ended. Enter your e-mail and password again.", 410);
  return person;
}
