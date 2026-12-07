// Brings the database up to date: applies db/migrations in order, then locks the tables (db/lock-data-api.sql).
//   npm run db:migrate        uses DIRECT_URL, else DATABASE_URL (from the environment, .env.local or .env)
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';

for (const file of ['.env.local', '.env']) { try { process.loadEnvFile(file); } catch { /* optional */ } }
const databaseSsl = url => /@(localhost|127\.0\.0\.1|\[::1\])(:\d+)?\//.test(url) ? false : 'require';
const url = process.env.DIRECT_URL || process.env.DATABASE_URL;
if (!url) { console.error('Set DIRECT_URL (or DATABASE_URL) to the owner connection string. See .env.example.'); process.exit(1); }

const root = new URL('../', import.meta.url);
const client = postgres(url, { ssl: databaseSsl(url), max: 1, prepare: false, onnotice: () => {} });
try {
  await migrate(drizzle(client), { migrationsFolder: fileURLToPath(new URL('db/migrations', root)) });
  console.log('Migrations applied.');
  await client.unsafe(await readFile(new URL('db/lock-data-api.sql', root), 'utf8'));
  console.log('Row Level Security is on for every table, and the Data API roles have no access.');
} finally {
  await client.end();
}
