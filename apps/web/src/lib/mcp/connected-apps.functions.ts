import { createServerFn } from "@tanstack/react-start";
import * as v from "valibot";

import { ensureSession } from "#/features/auth/auth.functions";

export const getConnectedApps = createServerFn({ method: "GET" }).handler(
  async ({ context }) => {
    const session = await ensureSession();
    const server = await import("./connected-apps.server");
    return server.listConnectedApps(context.db, session.user.id);
  },
);

export const disconnectConnectedApp = createServerFn({ method: "POST" })
  .validator(
    v.object({
      clientId: v.pipe(v.string(), v.minLength(1), v.maxLength(2048)),
    }),
  )
  .handler(async ({ data, context }) => {
    const session = await ensureSession();
    const server = await import("./connected-apps.server");
    await server.disconnectApp(context.db, session.user.id, data.clientId);
  });
