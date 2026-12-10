import { createMiddleware, createServerFn } from "@tanstack/react-start";
import { getRequest, setResponseHeader } from "@tanstack/react-start/server";
import * as v from "valibot";

import { ensureSession } from "#/lib/auth/auth.functions";

import * as keys from "./keys.server";

const sameOrigin = createMiddleware({ type: "function" }).server(({ next }) => {
  const request = getRequest();
  const site = request.headers.get("Sec-Fetch-Site");
  if (
    site !== "same-origin" &&
    (site !== null ||
      request.headers.get("Origin") !== new URL(request.url).origin)
  )
    throw new Error("Request must come from Texfolia.");
  return next();
});

export const listCompileKeys = createServerFn({ method: "GET" }).handler(
  async ({ context }) => {
    const { user } = await ensureSession();
    return keys.listCompileKeys(context.db, user.id);
  },
);

export const createCompileKey = createServerFn({ method: "POST" })
  .middleware([sameOrigin])
  .validator(v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(80)))
  .handler(async ({ context, data }) => {
    const { user } = await ensureSession();
    setResponseHeader("Cache-Control", "no-store");
    return keys.createCompileKey(context.db, user.id, data);
  });

export const revokeCompileKey = createServerFn({ method: "POST" })
  .middleware([sameOrigin])
  .validator(v.pipe(v.string(), v.uuid()))
  .handler(async ({ context, data }) => {
    const { user } = await ensureSession();
    await keys.revokeCompileKey(context.db, user.id, data);
  });
