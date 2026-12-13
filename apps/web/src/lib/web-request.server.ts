import { env, waitUntil } from "cloudflare:workers";

import { createDb, type Db } from "#/db";

import { sharedAuth, withAuthRequest, type Auth } from "./auth/auth";
import { lazy } from "./lazy";

export type WebRequestContext = { auth: Auth; db: Db };

export async function withWebRequest<T>(
  run: (context: WebRequestContext) => T,
  auth = sharedAuth,
): Promise<Awaited<T>> {
  let opened: Db | undefined;
  const db = lazy(
    () => (opened = createDb(env.HYPERDRIVE.connectionString, { max: 3 })),
  );
  try {
    return await withAuthRequest(
      {
        db,
        live: { collaboration: env.COLLABORATION, builds: env.BUILDS },
        waitUntil,
      },
      () => run({ auth: lazy(auth), db }),
    );
  } finally {
    if (opened) waitUntil(opened.$client.end());
  }
}

export type WebHttpHandler<Param extends string = never> = (input: {
  request: Request;
  context: WebRequestContext;
  params: Record<Param, string>;
}) => Response | Promise<Response>;
