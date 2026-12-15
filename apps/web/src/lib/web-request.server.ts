import { env, waitUntil } from "cloudflare:workers";

import { createDb, type Db } from "~/db";

import { sharedAuth, withAuthRequest, type Auth } from "./auth/auth";

export type WebRequestContext = { auth: Auth; db: Db };

function lazy<T extends object>(create: () => T): T {
  let value: T | undefined;
  return new Proxy({} as T, {
    get(_, key) {
      value ??= create();
      const property: unknown = Reflect.get(value, key);
      return typeof property === "function" ? property.bind(value) : property;
    },
    has: (_, key) => Reflect.has((value ??= create()), key),
  });
}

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

export type WebApiEvent = {
  request: Request;
  context: WebRequestContext;
  params?: Record<string, string>;
};

export function apiHandler<Param extends string = never>(
  handler: WebHttpHandler<Param>,
) {
  return (event: WebApiEvent) =>
    handler({
      request: event.request,
      context: event.context,
      params: event.params ?? {},
    });
}
