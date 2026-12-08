import { createFileRoute } from "@tanstack/react-router";

import { clientLazy } from "#/lib/client-lazy";
import { getConnectedApps } from "#/lib/mcp/connected-apps.functions";
import { getConnections } from "#/lib/settings/account-settings.functions";

const ConnectionsPage = clientLazy(
  import.meta.env.SSR
    ? null
    : async () =>
        (
          await import("#/routes/settings/connections/-components/connections-page")
        ).ConnectionsPage,
);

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
