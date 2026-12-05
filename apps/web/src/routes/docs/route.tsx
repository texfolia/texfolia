import { createFileRoute, Outlet } from "@tanstack/react-router";
import { RootProvider } from "fumadocs-ui/provider/tanstack";

import docsCss from "#/docs.css?url";

// Fumadocs' styles and providers apply under /docs only.
export const Route = createFileRoute("/docs")({
  head: () => ({ links: [{ rel: "stylesheet", href: docsCss }] }),
  component: DocsRoot,
});

function DocsRoot() {
  return (
    // The site follows the system color scheme, set in the root route.
    <RootProvider theme={{ enabled: false }}>
      <Outlet />
    </RootProvider>
  );
}
