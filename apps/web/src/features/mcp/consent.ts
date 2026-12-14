import { readScope, writeScope } from "./oauth";

/**
 * Where a redirect URI sends the user: a web address's host, or the whole URI
 * for an app's own scheme, whose "host" any app can claim.
 */
function destination(uri: string | null) {
  if (!uri || !URL.canParse(uri)) return null;
  const url = new URL(uri);
  return url.protocol === "https:" || url.protocol === "http:" ? url.host : uri;
}

/**
 * What the consent page shows. A client's name is its own claim, so the page
 * also shows the hosts it can't fake: where its metadata document lives, and
 * where the authorization code is sent.
 */
export function consentRequest({
  clientId,
  clientName,
  redirectUri,
  scope,
}: {
  clientId: string;
  clientName?: string | null;
  redirectUri: string | null;
  scope: string | null;
}) {
  const scopes = (scope ?? `${readScope} ${writeScope}`)
    .split(" ")
    .filter(Boolean);
  const metadataHost =
    clientId.startsWith("https://") && URL.canParse(clientId)
      ? new URL(clientId).host
      : null;
  return {
    clientName: clientName?.trim().slice(0, 100) || null,
    metadataHost,
    redirectTo: destination(redirectUri),
    scopes,
    read: scopes.includes(readScope),
    write: scopes.includes(writeScope),
  };
}

export type ConsentRequest = ReturnType<typeof consentRequest>;

/** The scopes to grant: write only when the user left it checked. */
export function grantedScopes(request: ConsentRequest, allowWrite: boolean) {
  return request.scopes.filter((scope) => scope !== writeScope || allowWrite);
}
