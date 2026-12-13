import { isPublicRoutableHost } from "@better-auth/core/utils/host";
import type { ClientMetadataResourceFetch } from "@better-auth/oauth-provider";

/** Read projects, files, compile results, PDFs and comments. */
export const readScope = "projects:read";
/** Edit files, compile, and add comments, as far as the user's role allows. */
export const writeScope = "projects:write";
export const mcpScopes = [readScope, writeScope] as const;

/** The MCP endpoint's path, which is also its OAuth resource identifier. */
export const mcpPath = "/mcp";

export function mcpResource(baseURL: string) {
  return new URL(mcpPath, baseURL).href;
}

/**
 * Fetches a client's metadata document (CIMD) from a Worker. The Node transport
 * Better Auth ships resolves the host once and pins the connection, which a
 * Worker can't do: it has no DNS or socket API under fetch. A Worker's fetch
 * leaves from Cloudflare's network, which has no route to private or loopback
 * addresses, so a hostname that resolves there fails instead of reaching an
 * internal service. What's left to refuse here is anything that isn't a public
 * HTTPS host name, our own host, and redirects.
 */
export function createClientMetadataFetch(
  baseURL: string,
): ClientMetadataResourceFetch {
  const ownHost = new URL(baseURL).hostname;
  return async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    if (url.protocol !== "https:")
      throw new TypeError("Client metadata must be served over HTTPS");
    if (request.method !== "GET" && request.method !== "HEAD")
      throw new TypeError("Client metadata is fetched with GET or HEAD only");
    const host = url.hostname.replace(/^\[|\]$/g, "");
    // IP literals are refused outright: a client ID names its domain.
    if (
      /^[\d.]+$/.test(host) ||
      host.includes(":") ||
      !isPublicRoutableHost(host) ||
      host === ownHost
    )
      throw new TypeError("Client metadata must come from a public host name");
    return fetch(request, { redirect: "manual" });
  };
}
