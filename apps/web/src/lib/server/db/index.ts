import { drizzle } from "drizzle-orm/node-postgres";
import { Client } from "pg";

import { authRelations } from "./auth-schema";
import { relations } from "./schema";

/**
 * Connects at the first query, so that a page without one opens no connection.
 * The loaders of a page run side by side on one client, so queries take turns.
 */
class LazyClient extends Client {
  #connected?: Promise<unknown>;
  #last: Promise<unknown> = Promise.resolve();

  override query = ((...args: Parameters<Client["query"]>) => {
    const last = this.#last;
    const result = (async () => {
      await last;
      await (this.#connected ??= this.connect());
      return super.query(...args);
    })();
    this.#last = result.catch(() => {});
    return result;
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
