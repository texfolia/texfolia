import { createFileRoute } from "@tanstack/react-router";

import { ConnectionsPage } from "#/components/settings/connections/connections-page";
import { getConnections } from "#/lib/settings/account-settings.functions";

export const Route = createFileRoute("/settings/connections")({
  // The router keeps raw search values that a validator omits.
  validateSearch: (search: Record<string, unknown>): { error?: string } => ({
    error: typeof search.error === "string" ? search.error : undefined,
  }),
  loader: () => getConnections(),
  component: ConnectionsPage,
});
