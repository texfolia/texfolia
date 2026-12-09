import { QueryClientProvider } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";

import { createCollectionQueryClient } from "#/lib/query-collection";

/**
 * Server reads for one open project. Kept out of the root route so that pages
 * without a workspace do not download TanStack Query.
 */
export function WorkspaceQueries({ children }: { children: ReactNode }) {
  const [client] = useState(createCollectionQueryClient);
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
