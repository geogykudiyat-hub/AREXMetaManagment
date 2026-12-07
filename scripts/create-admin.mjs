// Creates the first administrator. The app has no sign-up page, so this is the only way in at the start.
// Refuses to run when an active administrator already exists.
//   npm run db:create-admin      uses DIRECT_URL, else DATABASE_URL (from the environment, .env.local or .env)
import { createInterface } from 'node:readline';
import { stdin, stdout } from 'node:process';
import { Writable } from 'node:stream';
import postgres from 'postgres';
import { hashPassword } from '../lib/passwords.ts';

for (const file of ['.env.local', '.env']) { try { process.loadEnvFile(file); } catch { /* optional */ } }
const databaseSsl = url => /@(localhost|127\.0\.0\.1|\[::1\])(:\d+)?\//.test(url) ? false : 'require';
const url = process.env.DIRECT_URL || process.env.DATABASE_URL;
if (!url) { console.error('Set DIRECT_URL (or DATABASE_URL) to the owner connection string. See .env.example.'); process.exit(1); }

// Typed characters echo through this stream, so it can be muted while a password is typed. Answers are read from a
// queue of lines, so pasted or piped answers are not lost.
const output = new Writable({ write(chunk, encoding, done) { if (!output.muted) stdout.write(chunk, encoding); done(); } });
const rl = createInterface({ input: stdin, output, terminal: stdin.isTTY });
const lines = rl[Symbol.asyncIterator]();
const nextLine = async () => { const { value, done } = await lines.next(); if (done) throw new Error('No answer was given.'); return value; };
const ask = async question => { stdout.write(`${question}: `); return (await nextLine()).trim(); };
async function askHidden(question) {
  stdout.write(`${question}: `); output.muted = true;
  try { return await nextLine(); } finally { output.muted = false; stdout.write('\n'); }
}

const sql = postgres(url, { ssl: databaseSsl(url), max: 1, prepare: false, onnotice: () => {} });
try {
  console.log(`\nDatabase: ${new URL(url).host}`);
  const [existing] = await sql`select full_name, email from accounts.users where role = 'admin' and active limit 1`;
  if (existing) throw new Error(`An administrator already exists (${existing.full_name}, ${existing.email}).`);
  const fullName = await ask('Full name');
  const email = (await ask('E-mail (used to sign in; codes are sent here)')).toLowerCase();
  if (!fullName || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('Enter a name and a valid e-mail.');
  const password = await askHidden('Password (at least 12 characters, not shown)');
  if (password.length < 12) throw new Error('Use at least 12 characters.');
  if (password !== await askHidden('Repeat the password')) throw new Error('The passwords do not match.');
  if ((await ask(`Create ${fullName} (admin) signing in as ${email}? Type yes`)).toLowerCase() !== 'yes') throw new Error('Nothing was created.');
  const now = new Date().toISOString();
  await sql`insert into accounts.users (full_name, email, role, password_hash, password_changed_at, created_at)
    values (${fullName}, ${email}, 'admin', ${await hashPassword(password)}, ${now}, ${now})`;
  console.log(`\n${fullName} can now sign in with ${email}.`);
} catch (error) {
  console.error(`\n${error instanceof Error ? error.message : error}`);
  process.exitCode = 1;
} finally {
  rl.close();
  await sql.end();
}
