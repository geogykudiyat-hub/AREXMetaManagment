// Sign-in rules shared by the server and the sign-in screen: e-mail and password, then a 6-digit code by e-mail.

export const loginCodeLength = 6;
export const loginCodeMinutes = 5;
export const loginMaxAttempts = 5;
export const loginMaxSends = 3;
export const loginResendSeconds = 30;
/** At most this many code requests per person in the window, so the password step cannot flood their inbox. */
export const loginMaxChallenges = 5;
export const loginChallengeWindowMinutes = 15;
export const trustedDeviceDays = 30;
/** A session ends after this many hours without anyone using the app; using it keeps the session going. */
export const sessionHours = 12;

/** Wrong passwords allowed per e-mail, and failed sign-ins per network address, in the window below. */
export const passwordMaxFailures = 5;
export const addressMaxFailures = 20;
export const passwordLockMinutes = 15;

/** In test mode nothing is sent and every sign-in code is this. */
export const testLoginCode = "123456";

export const sessionCookieName = "arex_meta_management_session";
export const deviceCookieName = "arex_meta_management_device";

/**
 * Where test mode may be used at all: on a developer's machine (not on Vercel), on a Vercel deployment that sets
 * ALLOW_TEST_SIGN_IN=1 (staging on a test database), and on Production only while ALLOW_TEST_SIGN_IN_BEFORE_LAUNCH=1.
 */
export function testSignInAllowed(env: Record<string, string | undefined> = process.env) {
  if (env.VERCEL_ENV === "production") return env.ALLOW_TEST_SIGN_IN_BEFORE_LAUNCH === "1";
  return !env.VERCEL || env.ALLOW_TEST_SIGN_IN === "1";
}

export function randomLoginCode() {
  const [value] = crypto.getRandomValues(new Uint32Array(1));
  return String(value % 10 ** loginCodeLength).padStart(loginCodeLength, "0");
}

/** "g•••@example.com": enough to recognise the mailbox. */
export function maskEmail(email: string) {
  const [name, domain] = email.split("@");
  return domain ? `${name.slice(0, 1)}•••@${domain}` : "your e-mail";
}

/** Seconds until another code can be sent, from when the last one went out. */
export function resendWait(lastSentAt: string, now = Date.now()) {
  return Math.max(0, Math.ceil((Date.parse(lastSentAt) + loginResendSeconds * 1000 - now) / 1000));
}

export type LoginStep =
  | { signedIn: true }
  | { signedIn: false; challengeId: string; sentTo: string; testMode: boolean; resendIn: number; expiresInMinutes: number };
