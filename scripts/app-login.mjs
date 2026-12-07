// Gives the app's restricted database login (arex_meta_management_app) a new password and prints the DATABASE_URL to put in Vercel.
// Run it once after the first `npm run db:migrate`, and again whenever the password should change (then update Vercel).
import postgres from 'postgres';

for (const file of ['.env.local', '.env']) { try { process.loadEnvFile(file); } catch { /* optional */ } }
const databaseSsl = url => /@(localhost|127\.0\.0\.1|\[::1\])(:\d+)?\//.test(url) ? false : 'require';
const url = process.env.DIRECT_URL || process.env.DATABASE_URL;
if (!url) { console.error('Set DIRECT_URL (or DATABASE_URL) to the owner connection string. See .env.example.'); process.exit(1); }

const sql = postgres(url, { ssl: databaseSsl(url), max: 1, prepare: false, onnotice: () => {} });
try {
  const [role] = await sql`select 1 from pg_roles where rolname = 'arex_meta_management_app'`;
  if (!role) throw new Error('The arex_meta_management_app login does not exist yet. Run `npm run db:migrate` first.');
  const password = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  await sql.unsafe(`alter role arex_meta_management_app with login password '${password}'`);
  const owner = new URL(url);
  // Supabase's pooler names the login "<role>.<project-ref>"; a plain Postgres uses the role name alone.
  const projectRef = owner.username.includes('.') ? owner.username.slice(owner.username.indexOf('.') + 1) : '';
  const app = new URL(url);
  app.username = projectRef ? `arex_meta_management_app.${projectRef}` : 'arex_meta_management_app';
  app.password = password;
  if (app.hostname.endsWith('.pooler.supabase.com')) app.port = '5432';
  if (databaseSsl(url)) app.searchParams.set('sslmode', 'require');
  console.log('\narex_meta_management_app can now sign in. Put this in Vercel as DATABASE_URL (Production), then redeploy:\n');
  console.log(app.toString());
  console.log('\nKeep it private. Running this again replaces the password; the old one stops working.');
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await sql.end();
}
