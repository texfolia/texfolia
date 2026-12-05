/**
 * Documentation used to be its own site at docs.<domain>, such as
 * docs.texfolia.com/sharing/. Requests there redirect permanently to the same
 * page under /docs on the main domain, keeping the query string.
 */
export function oldDocsRedirect(requestUrl: string) {
  const url = new URL(requestUrl);
  if (!url.hostname.startsWith("docs.")) return null;
  url.hostname = url.hostname.slice("docs.".length);
  url.pathname = `/docs${url.pathname}`.replace(/\/+$/, "");
  return Response.redirect(url, 301);
}
