import { createFileRoute } from "@tanstack/react-router";

import { getConnectedApps } from "#/lib/mcp/connected-apps.functions";
import { getConnections } from "#/lib/settings/account-settings.functions";
import { ConnectionsPage } from "#/routes/settings/connections/-components/connections-page";

export const Route = createFileRoute("/settings/connections")({
  // The router keeps raw search values that a validator omits.
  validateSearch: (search: Record<string, unknown>): { error?: string } => ({
    error: typeof search.error === "string" ? search.error : undefined,
  }),
  loader: async () => {
    const [accounts, apps] = await Promise.all([
      getConnections(),
      getConnectedApps(),
    ]);
    return { accounts, apps };
  },
  component: ConnectionsPage,
});
