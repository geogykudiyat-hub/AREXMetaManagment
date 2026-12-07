// Test sign-ins for every role, at the institution named "Test Institution" (its centers "Test Center" and
// "Johan Jewellers"). Run again at any time: the same people are kept, their centers are reset and each gets a new
// password. The passwords are written only to test-profiles.local.md (git-ignored), never printed.
//   npm run db:test-profiles            create or refresh them
//   npm run db:test-profiles -- --remove   switch them all off (deactivated, can't sign in)
// Uses DIRECT_URL, else DATABASE_URL (from the environment, .env.local or .env).
import { writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import postgres from 'postgres';
import { hashPassword } from '../lib/passwords.ts';

for (const file of ['.env.local', '.env']) { try { process.loadEnvFile(file); } catch { /* optional */ } }
const databaseSsl = url => /@(localhost|127\.0\.0\.1|\[::1\])(:\d+)?\//.test(url) ? false : 'require';
const url = process.env.DIRECT_URL || process.env.DATABASE_URL;
if (!url) { console.error('Set DIRECT_URL (or DATABASE_URL) to the owner connection string. See .env.example.'); process.exit(1); }

const institutionName = 'Test Institution';
// e-mails on .test, which can never receive mail: sign in with the code the sign-in page shows in test mode.
const profiles = [
  { email: 'admin@arex.test', name: 'Test Admin', role: 'admin', centers: [] , note: 'Administrator: every institution, chooses one after sign-in.' },
  { email: 'manager.both@arex.test', name: 'Test Manager Both', role: 'member', centers: [['Test Center', 'manager'], ['Johan Jewellers', 'manager']], note: 'Manages both centers: can transfer between them.' },
  { email: 'manager.testcenter@arex.test', name: 'Test Manager One', role: 'member', centers: [['Test Center', 'manager']], note: 'Manages Test Center only: can transfer only within it.' },
  { email: 'sales.testcenter@arex.test', name: 'Test Sales One', role: 'member', centers: [['Test Center', 'sales']], note: 'Sales at Test Center: sees only their own enquiries, cannot transfer.' },
  { email: 'sales.johan@arex.test', name: 'Test Sales Two', role: 'member', centers: [['Johan Jewellers', 'sales']], note: 'Sales at Johan Jewellers (Test Institution).' },
];
const remove = process.argv.includes('--remove');
// 18 letters and digits: easy to type, nothing to confuse (no 0/O, 1/l).
const alphabet = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';
const newPassword = () => Array.from(randomBytes(18), b => alphabet[b % alphabet.length]).join('');

const sql = postgres(url, { ssl: databaseSsl(url), max: 1, prepare: false, onnotice: () => {} });
try {
  if (remove) {
    const gone = await sql`update accounts.users set active = false, deactivated_at = ${new Date().toISOString()}
      where email in ${sql(profiles.map(p => p.email))} and active returning email`;
    await sql`delete from sign_in.sessions where user_id in (select id from accounts.users where email in ${sql(profiles.map(p => p.email))})`;
    console.log(`Switched off ${gone.length} test profiles.`);
  } else {
    const [institution] = await sql`select id from org.institutions where name = ${institutionName} and deleted_at is null`;
    if (!institution) throw new Error(`No institution named "${institutionName}". Create it in Institutions Setup first.`);
    const centers = await sql`select id, name from org.centers where institution_id = ${institution.id} and deleted_at is null`;
    const centerId = name => {
      const found = centers.find(c => c.name === name);
      if (!found) throw new Error(`"${institutionName}" has no center named "${name}".`);
      return found.id;
    };
    const now = new Date().toISOString();
    const saved = [];
    await sql.begin(async tx => {
      for (const p of profiles) {
        const password = newPassword();
        const hash = await hashPassword(password);
        // A changed password ends the profile's old sessions (sign_in.sessions keeps the old time).
        const [user] = await tx`insert into accounts.users (full_name, email, role, active, password_hash, password_changed_at, created_at, institution_id, must_change_password, deactivated_at)
          values (${p.name}, ${p.email}, ${p.role}, true, ${hash}, ${now}, ${now}, ${p.role === 'admin' ? null : institution.id}, false, null)
          on conflict (email) do update set full_name = excluded.full_name, role = excluded.role, active = true, password_hash = excluded.password_hash,
            password_changed_at = excluded.password_changed_at, institution_id = excluded.institution_id, must_change_password = false, deactivated_at = null
          returning id`;
        await tx`delete from org.staff_centers where user_id = ${user.id}`;
        for (const [center, role] of p.centers) {
          await tx`insert into org.staff_centers (user_id, center_id, role, added_at) values (${user.id}, ${centerId(center)}, ${role}, ${now})`;
        }
        saved.push({ ...p, password });
      }
    });
    const lines = [
      '# Test sign-ins (local only, never commit)', '',
      `Made by \`npm run db:test-profiles\` on ${now}. Running it again gives everyone a new password.`,
      'Sign-in is in test mode: after the password, enter the code shown on the sign-in page.', '',
      '| Who | E-mail | Password | Centers |', '| --- | --- | --- | --- |',
      ...saved.map(p => `| ${p.name} | ${p.email} | \`${p.password}\` | ${p.centers.map(([c, r]) => `${c} (${r})`).join(', ') || 'All institutions'} |`),
      '', ...saved.map(p => `- **${p.name}**: ${p.note}`), '',
    ];
    await writeFile(new URL('../test-profiles.local.md', import.meta.url), lines.join('\n'), { mode: 0o600 });
    console.log(`Ready: ${saved.map(p => p.email).join(', ')}.\nPasswords are in test-profiles.local.md.`);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await sql.end();
}
