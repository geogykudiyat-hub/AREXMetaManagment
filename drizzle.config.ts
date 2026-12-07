import { defineConfig } from "drizzle-kit";

// `npm run db:generate` writes a migration from the schema files; `npm run db:migrate` applies it.
export default defineConfig({
  out: "./db/migrations",
  schema: ["./db/schema.ts"],
  dialect: "postgresql",
  dbCredentials: { url: process.env.DIRECT_URL ?? process.env.DATABASE_URL ?? "" },
});
