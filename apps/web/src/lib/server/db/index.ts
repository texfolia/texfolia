import { drizzle } from "drizzle-orm/node-postgres";
import { Client } from "pg";

import { authRelations } from "./auth-schema";
import { relations } from "./schema";

/** Connects on the first query, so that a page without one opens no connection. */
class LazyClient extends Client {
  #connected?: Promise<unknown>;

  override query = (async (...args: Parameters<Client["query"]>) => {
    await (this.#connected ??= this.connect());
    return super.query(...args);
  }) as Client["query"];
}

export async function createDb(connectionString: string) {
  return drizzle({
    client: new LazyClient({ connectionString }),
    relations: { ...relations, ...authRelations },
  });
}

/** The database of the Worker. The caller ends the connection. */
export async function connectDb() {
  const { env } = await import("cloudflare:workers");
  return createDb(env.HYPERDRIVE?.connectionString ?? env.DATABASE_URL);
}

/** Opens the database for one unit of work outside a web request. */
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
