import { query } from "@solidjs/router";
import * as v from "valibot";

import * as keys from "~/features/compile/keys.server";
import { loginRedirect, readSession, requestEvent } from "~/lib/auth/session";

async function compileKeySession() {
  const event = requestEvent();
  const session = await (event.locals.session ??= readSession(event));
  if (!session) throw loginRedirect("/settings/compile-keys");
  event.response?.headers.set("Cache-Control", "private, no-store");
  const { db, auth } = event.locals.web;
  return { event, db, auth, userId: session.user.id };
}

function requireSameOrigin(request: Request) {
  const site = request.headers.get("Sec-Fetch-Site");
  if (
    site !== "same-origin" &&
    (site !== null ||
      request.headers.get("Origin") !== new URL(request.url).origin)
  )
    throw new Error("Request must come from Texfolia.");
}

export async function readCompileKeys() {
  "use server";
  const { db, userId } = await compileKeySession();
  return keys.listCompileKeys(db, userId);
}

export const loadCompileKeys = query(readCompileKeys, "compile-keys");

export async function addCompileKey(input: string) {
  "use server";
  const label = v.parse(
    v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(80)),
    input,
  );
  const { event, auth, userId } = await compileKeySession();
  requireSameOrigin(event.request);
  return keys.createCompileKey(auth, userId, label);
}

export async function removeCompileKey(input: string) {
  "use server";
  const id = v.parse(
    v.pipe(v.string(), v.minLength(1), v.maxLength(100)),
    input,
  );
  const { event, db, userId } = await compileKeySession();
  requireSameOrigin(event.request);
  await keys.revokeCompileKey(db, userId, id);
}
