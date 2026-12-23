import { Pool } from "pg";

export const DATABASE_URL =
  process.env.DATABASE_URL ??
  "postgres://postgres:postgres@localhost:5432/postgres";

async function hasDatabase() {
  if (process.env.DATABASE_URL) return true;
  const pool = new Pool({
    connectionString: DATABASE_URL,
    max: 1,
    connectionTimeoutMillis: 500,
  });
  try {
    await pool.query('SELECT 1 FROM "stripe_webhook_event" LIMIT 1');
    return true;
  } catch {
    return false;
  } finally {
    await pool.end().catch(() => {});
  }
}

/** Whether database tests can run. With DATABASE_URL set, they always do. */
export const runDbTests = await hasDatabase();
