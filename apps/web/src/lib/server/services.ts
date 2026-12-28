import type { S3Client } from "@aws-sdk/client-s3";
import type { User } from "better-auth";
import { tanstackStartCookies } from "better-auth/tanstack-start";

import { type Auth, createAuth } from "#lib/server/auth.ts";
import { connectDb, type Db } from "#lib/server/db/index.ts";
import { createS3Client } from "#lib/server/storage.ts";

/** What the server's operations work with, however they are reached. */
export interface Services {
  db: Db;
  auth: Auth;
  s3: S3Client;
}

export interface RequestContext extends Services {
  user?: User;
}

/** The services of one request. Workers close the connection when it ends. */
export async function requestServices(): Promise<Services> {
  const db = await connectDb();
  let auth: Auth | undefined;
  return {
    db,
    // Better Auth queries the database as soon as it exists.
    auth: new Proxy({} as Auth, {
      get(_, key) {
        auth ??= createAuth(db, [tanstackStartCookies()]);
        return Reflect.get(auth, key);
      },
    }),
    s3: createS3Client(),
  };
}
