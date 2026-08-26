import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema";

const { Pool } = pg;

// NB: NUMERIC/DECIMAL columns coming back as JS numbers (not strings) is
// controlled at the Drizzle schema level (`numeric(..., { mode: "number" })`
// in lib/db/src/schema/*), not here — Drizzle's PgNumeric column type hardcodes
// its own mapFromDriverValue to always return a string regardless of what
// pg's own type parser registry says, so a `pg.types.setTypeParser` override
// here would be dead code for anything read through Drizzle.

if (!process.env.DATABASE_URL) {
  throw new Error(
    "DATABASE_URL must be set. Did you forget to provision a database?",
  );
}

// SSL is required by every remote Postgres host (Railway, Supabase, Neon,
// RDS, ...) but not by a plain local Postgres. Hardcoding a Railway-specific
// hostname check here (the previous approach) silently connects without SSL
// to any other remote provider — this checks for a local/loopback host
// instead, which is the actual thing that determines whether SSL is needed.
const dbHost = new URL(process.env.DATABASE_URL).hostname;
const isLocalDb = dbHost === "localhost" || dbHost === "127.0.0.1" || dbHost === "::1";

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: isLocalDb ? false : { rejectUnauthorized: false },
});
export const db = drizzle(pool, { schema });

export * from "./schema";
