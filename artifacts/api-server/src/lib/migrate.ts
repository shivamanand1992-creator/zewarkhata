import pg from "pg";
import { logger } from "./logger";

export async function runMigrations(): Promise<void> {
  const dbUrl = process.env.DATABASE_URL ?? "";
  const maskedUrl = dbUrl.replace(/(:)([^:@]+)(@)/, (_m, c, p, a) => `${c}${p.slice(0, 4)}...${a}`);
  logger.info({ maskedUrl }, "Running migrations");

  // Mirror lib/db/src/index.ts's loopback check — this runs a separate
  // connection, so without this it disagreed with the query pool on whether
  // SSL is needed against a local (non-loopback-hostname) Postgres.
  const dbHost = new URL(dbUrl).hostname;
  const isLocalDb = dbHost === "localhost" || dbHost === "127.0.0.1" || dbHost === "::1";

  const client = new pg.Client({
    connectionString: dbUrl,
    ssl: isLocalDb ? false : { rejectUnauthorized: false },
  });

  try {
    await client.connect();
    logger.info("Connected to database, creating tables...");

    // This table backs the app's own login (routes/auth.ts, bcrypt + JWT) —
    // was missing here entirely, which meant /auth/register would fail with
    // "relation \"users\" does not exist" against any freshly migrated DB.
    await client.query(`
      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
    logger.info("users table ready");

    await client.query(`
      CREATE TABLE IF NOT EXISTS profiles (
        id SERIAL PRIMARY KEY,
        user_id TEXT NOT NULL UNIQUE,
        shop_name TEXT NOT NULL,
        shop_address TEXT NOT NULL,
        gst_number TEXT NOT NULL,
        upi_id TEXT NOT NULL,
        state TEXT NOT NULL,
        phone TEXT,
        email TEXT,
        logo_url TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
    // Idempotent for pre-existing databases created before logo_url existed —
    // CREATE TABLE IF NOT EXISTS above is a no-op on those, so the column
    // needs its own guarded ADD.
    await client.query(`
      ALTER TABLE profiles ADD COLUMN IF NOT EXISTS logo_url TEXT;
    `);
    logger.info("profiles table ready");

    await client.query(`
      CREATE TABLE IF NOT EXISTS invoices (
        id SERIAL PRIMARY KEY,
        user_id TEXT NOT NULL,
        invoice_number TEXT NOT NULL,
        customer_name TEXT NOT NULL,
        customer_address TEXT,
        customer_gstin TEXT,
        invoice_date TEXT NOT NULL,
        subtotal_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
        making_charges_total NUMERIC(12,2) NOT NULL DEFAULT 0,
        gst_jewel_total NUMERIC(12,2) NOT NULL DEFAULT 0,
        gst_making_total NUMERIC(12,2) NOT NULL DEFAULT 0,
        total_amount NUMERIC(12,2) NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
    // One invoice number per shop: duplicates are a GST problem.
    await client.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS invoices_user_number_uniq
      ON invoices (user_id, invoice_number);
    `);
    logger.info("invoices table ready");

    await client.query(`
      CREATE TABLE IF NOT EXISTS invoice_items (
        id SERIAL PRIMARY KEY,
        invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
        item_type TEXT,
        description TEXT NOT NULL,
        gross_weight NUMERIC(10,3),
        net_weight NUMERIC(10,3),
        selling_price_per_gram NUMERIC(12,2),
        gemstone_price NUMERIC(12,2),
        amount NUMERIC(12,2) NOT NULL,
        making_charge_percent NUMERIC(5,2) NOT NULL DEFAULT 0,
        making_charge_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
        gst_jewel NUMERIC(12,2) NOT NULL DEFAULT 0,
        gst_making NUMERIC(12,2) NOT NULL DEFAULT 0,
        item_total NUMERIC(12,2) NOT NULL,
        hsn_code TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
    logger.info("invoice_items table ready");

    logger.info("All migrations completed successfully");
  } catch (err) {
    logger.error({ err }, "Migration failed");
    throw err;
  } finally {
    await client.end();
  }
}
