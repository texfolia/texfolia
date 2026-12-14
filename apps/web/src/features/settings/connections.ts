import { query } from "@solidjs/router";
import * as v from "valibot";

import {
  disconnectApp,
  listConnectedApps,
} from "#/features/mcp/connected-apps.server";
import { listConnections } from "#/features/settings/connections.server";
import { loginRedirect, readSession, requestEvent } from "#/lib/auth/session";

async function connectionSettingsSession() {
  const event = requestEvent();
  const session = await (event.locals.session ??= readSession(event));
  if (!session) throw loginRedirect("/settings/connections");
  return { db: event.locals.web.db, userId: session.user.id };
}

export async function readConnections() {
  "use server";
  const { db, userId } = await connectionSettingsSession();
  const [accounts, apps] = await Promise.all([
    listConnections(db, userId),
    listConnectedApps(db, userId),
  ]);
  return { accounts, apps };
}

export const loadConnections = query(readConnections, "account-connections");

export async function removeConnectedApp(input: string) {
  "use server";
  const clientId = v.parse(
    v.pipe(v.string(), v.minLength(1), v.maxLength(2048)),
    input,
  );
  const { db, userId } = await connectionSettingsSession();
  await disconnectApp(db, userId, clientId);
}
