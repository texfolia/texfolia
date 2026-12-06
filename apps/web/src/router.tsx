import { createRouter as createTanStackRouter } from "@tanstack/react-router";
import { createIsomorphicFn } from "@tanstack/react-start";
import { getRequestHeader } from "@tanstack/react-start/server";

import { cspNonceHeader } from "./lib/security-headers";
import { routeTree } from "./routeTree.gen";

const getNonce = createIsomorphicFn()
  .server(() => getRequestHeader(cspNonceHeader))
  .client(() => undefined);

export function getRouter() {
  const router = createTanStackRouter({
    routeTree,
    scrollRestoration: true,
    defaultPreload: "intent",
    // Reuses what hovering a link loaded when the link is then clicked.
    defaultPreloadStaleTime: 30_000,
    ssr: { nonce: getNonce() },
  });

  return router;
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof getRouter>;
  }
}
