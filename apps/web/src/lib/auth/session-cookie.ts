const sessionCookieNames = new Set([
  "better-auth.session_token",
  "__Secure-better-auth.session_token",
]);

/**
 * Whether a request carries a Better Auth session cookie. Requests without one
 * can never have a session, so session checks can answer `null` without
 * initializing Better Auth or opening a Postgres connection.
 */
export function hasSessionCookie(headers: Headers): boolean {
  const cookie = headers.get("cookie");
  if (!cookie) return false;
  for (const pair of cookie.split(";")) {
    const eq = pair.indexOf("=");
    if (eq === -1) continue;
    const name = pair.slice(0, eq).trim();
    if (sessionCookieNames.has(name) && pair.slice(eq + 1).trim().length > 0)
      return true;
  }
  return false;
}
