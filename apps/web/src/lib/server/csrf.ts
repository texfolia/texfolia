import type { RequestEvent } from "@sveltejs/kit";

/** Where OAuth clients send forms without a browser: no Origin, no cookies. */
const oauthClientEndpoints = new Set([
  "/api/auth/oauth2/token",
  "/api/auth/oauth2/revoke",
  "/api/auth/oauth2/introspect",
]);

const mutatingMethods = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/** What a page on another site can send without the browser asking us first. */
const formContentTypes = new Set([
  "application/x-www-form-urlencoded",
  "multipart/form-data",
  "text/plain",
  "application/x-sveltekit-formdata",
  "text/ping",
]);

/**
 * SvelteKit's own check of cross-site forms, which runs before hooks and so
 * cannot let OAuth clients through. It is turned off in `vite.config.ts` in
 * favor of this one, which differs only in that exemption.
 */
export function crossSiteFormResponse({
  request,
  url,
}: Pick<RequestEvent, "request" | "url">): Response | undefined {
  const { method, headers } = request;
  const origin = headers.get("origin");
  const contentType = headers.get("content-type");
  const type = contentType?.split(";", 1)[0]?.trim().toLowerCase() ?? "";
  if (
    !mutatingMethods.has(method) ||
    (contentType && !formContentTypes.has(type)) ||
    origin === url.origin
  )
    return;
  if (
    method === "POST" &&
    origin === null &&
    !headers.has("cookie") &&
    oauthClientEndpoints.has(url.pathname)
  )
    return;

  const message = `Cross-site ${method} form submissions are forbidden`;
  return headers.get("accept") === "application/json"
    ? Response.json({ message }, { status: 403 })
    : new Response(message, { status: 403 });
}
