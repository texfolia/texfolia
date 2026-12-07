import { createMiddleware, createStart } from "@tanstack/react-start";
import { createDb, type Db } from "@texfolia/db";
import { env, waitUntil } from "cloudflare:workers";

import { sharedAuth, withAuthRequest } from "./features/auth/auth";
import { lazy } from "./lib/lazy";

const requestContext = createMiddleware().server(async ({ next }) => {
  // Pages, assets and cookie-cached sessions never open a pool. Three
  // connections let one request's parallel queries run at once.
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
      () => next({ context: { auth: lazy(sharedAuth), db } }),
    );
  } finally {
    // The response need not wait for the pool to close; end() still lets
    // queries in flight finish. Streamed bodies open their own db.
    if (opened) waitUntil(opened.$client.end());
  }
});

export const startInstance = createStart(() => ({
  requestMiddleware: [requestContext],
}));

declare module "@tanstack/react-start" {
  interface Register {
    config: Awaited<ReturnType<typeof startInstance.getOptions>>;
  }
}
