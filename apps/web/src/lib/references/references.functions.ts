import { createServerFn } from "@tanstack/react-start";
import {
  getRequestHeaders,
  setResponseHeader,
} from "@tanstack/react-start/server";
import { env } from "cloudflare:workers";
import { z } from "zod";

export const findReference = createServerFn({ method: "GET" })
  .validator(z.object({ input: z.string() }))
  .handler(async ({ data, context }) => {
    const { findReferenceForUser } = await import("./references.server");
    setResponseHeader("Cache-Control", "no-store");
    const session = await context.auth.api.getSession({
      headers: getRequestHeaders(),
    });
    const result = await findReferenceForUser({
      input: data.input,
      userId: session?.user.id ?? null,
      limiter: env.REFERENCE_LOOKUPS,
      cache:
        typeof caches === "undefined"
          ? undefined
          : await caches.open("references").catch(() => undefined),
    });
    if (result.kind === "rate-limited") setResponseHeader("Retry-After", "60");
    return result;
  });
