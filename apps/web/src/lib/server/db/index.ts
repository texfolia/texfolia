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

export type Db = Awaited<ReturnType<typeof createDb>>;

export type Transaction = Parameters<Parameters<Db["transaction"]>[0]>[0];
