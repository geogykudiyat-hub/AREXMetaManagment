function toBase64(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}
const fromBase64 = (value: string) => Uint8Array.from(atob(value), c => c.charCodeAt(0));

/** OWASP's current minimum for PBKDF2-HMAC-SHA256. Older hashes are upgraded at the owner's next sign-in (needsRehash). */
export const passwordIterations = 600_000;

async function derive(password: string, salt: Uint8Array, iterations: number) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations }, key, 256));
}

export async function hashPassword(password: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2-sha256$${passwordIterations}$${toBase64(salt)}$${toBase64(await derive(password, salt, passwordIterations))}`;
}

/** Compares in constant time. Returns null for a hash in an unknown format. */
export async function passwordMatches(password: string, stored: string) {
  const [algorithm, iterations, salt, expected] = stored.split("$");
  if (algorithm !== "pbkdf2-sha256" || !Number(iterations) || !salt || !expected) return null;
  const bits = await derive(password, fromBase64(salt), Number(iterations));
  const match = fromBase64(expected);
  let difference = bits.length ^ match.length;
  for (let i = 0; i < bits.length; i++) difference |= bits[i] ^ (match[i] ?? 0);
  return difference === 0;
}

export function needsRehash(stored: string) {
  const [algorithm, iterations] = stored.split("$");
  return algorithm !== "pbkdf2-sha256" || Number(iterations) < passwordIterations;
}
