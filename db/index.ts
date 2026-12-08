import { drizzle } from "drizzle-orm/postgres-js";
import { after } from "next/server";
import postgres from "postgres";
import * as schema from "./schema";

/** The schemas plain table names are looked up in. Keep in step with db/schema.ts and db/lock-data-api.sql. */
export const schemaNames = ["accounts", "sign_in", "enquiries", "shop", "meta_ads", "org", "sales", "audience"];

/** Any database not on this computer is reached over an encrypted connection, whatever the connection string says. */
export function databaseSsl(url: string) {
  return /@(localhost|127\.0\.0\.1|\[::1\])(:\d+)?\//.test(url) ? false : "require" as const;
}

function createDb() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set (see .env.example).");
  // Supabase's session pooler (port 5432). On Vercel each instance keeps one connection and stays awake until it has
  // closed (holdUntilClosed), so a paused instance never sits on a pooler slot. prepare: false keeps it stateless.
  const onVercel = Boolean(process.env.VERCEL);
  const closed = { wait: null as Promise<void> | null, resolve: () => {} };
  const client = postgres(url, {
    ssl: databaseSsl(url), prepare: false, max: Number(process.env.DATABASE_POOL_MAX ?? (onVercel ? 1 : 5)),
    idle_timeout: onVercel ? 3 : 10, connect_timeout: 15, fetch_types: false,
    connection: { search_path: [...schemaNames, "public"].join(", ") },
    onclose: () => { closed.resolve(); closed.wait = null; },
  });
  return Object.assign(drizzle(client, { schema }), {
    holdUntilClosed() {
      if (!onVercel) return;
      closed.wait ??= new Promise<void>(resolve => { closed.resolve = resolve; });
      try { after(Promise.race([closed.wait, new Promise<void>(resolve => setTimeout(resolve, 20_000))])); } catch { /* outside a request */ }
    },
  });
}

type Db = ReturnType<typeof createDb>;
const globalForDb = globalThis as unknown as { appDb?: Db };

/** One client per server instance (and per dev-server reload), not per request. */
export function getDb(): Db {
  const db = (globalForDb.appDb ??= createDb());
  db.holdUntilClosed();
  return db;
}
