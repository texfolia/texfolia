import { drizzle } from "drizzle-orm/node-postgres";
import { Client } from "pg";

import { authRelations } from "./auth-schema";
import { relations } from "./schema";

export async function createDb(connectionString: string) {
  const client = new Client({ connectionString });
  await client.connect();

  return drizzle({
    client,
    relations: { ...relations, ...authRelations },
  });
}

/** Connects to the database of the Worker. The caller ends the connection. */
export async function connectDb() {
  const { env } = await import("cloudflare:workers");
  return createDb(env.HYPERDRIVE?.connectionString ?? env.DATABASE_URL);
}

/** Connects to Postgres for one unit of work outside a web request. */
export async function withDb<T>(use: (db: Db) => Promise<T>) {
  const db = await connectDb();
  try {
    return await use(db);
  } finally {
    await db.$client.end();
  }
}

export type Db = Awaited<ReturnType<typeof createDb>>;

export type Transaction = Parameters<Parameters<Db["transaction"]>[0]>[0];
