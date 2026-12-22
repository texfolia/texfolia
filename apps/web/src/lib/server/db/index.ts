import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { authRelations } from "./auth-schema";
import { relations } from "./schema";

export function createDb(connectionString: string, { max = 2 } = {}) {
  const client = new Pool({
    connectionString,
    max,
    connectionTimeoutMillis: 10_000,
    idleTimeoutMillis: 10_000,
  });

  return drizzle({
    client,
    relations: { ...relations, ...authRelations },
  });
}

export type Db = ReturnType<typeof createDb>;

export type DbConnection = Omit<Db, "$client">;
