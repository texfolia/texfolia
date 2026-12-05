import { createFileRoute } from "@tanstack/react-router";

import { getConsentRequest } from "#/lib/mcp/consent.functions";

import { ConsentError, ConsentPage } from "./-components/consent-page";

// Where Texfolia's OAuth server asks the user to let an MCP client act for
// them. The query is the signed authorization request; nothing else in it is
// read.
export const Route = createFileRoute("/oauth/consent")({
  ssr: false,
  // The raw query: the router re-encodes `location.searchStr`, which breaks
  // the signature. Without SSR the loader always runs in the browser.
  loader: () => getConsentRequest({ data: { query: window.location.search } }),
  head: () => ({ meta: [{ title: "Connect an app | Texfolia" }] }),
  component: ConsentPage,
  errorComponent: ConsentError,
});
