import { query } from "@solidjs/router";
import * as v from "valibot";

import {
  disconnectApp,
  listConnectedApps,
} from "~/data/mcp/connected-apps.server";
import { listConnections } from "~/data/settings/connections.server";
import { requireSession } from "~/lib/auth/session";

export async function readConnections() {
  "use server";
  const { db, userId } = await requireSession("/settings/connections");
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
  const { db, userId } = await requireSession("/settings/connections");
  await disconnectApp(db, userId, clientId);
}
