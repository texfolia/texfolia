# Public auth abuse protection

Auth is configured in `apps/web/src/lib/auth.ts` using Better Auth's
built-in flows only. The login page supports GitHub, Google, GitLab, and
Microsoft, plus a 6-digit email code. The code expires in 5 minutes, is stored
hashed, and allows 3 attempts. Verifying it signs in an existing account or
creates a verified one. Stripe customers are created at checkout, not when the
account is created, so a code request never reaches Stripe. The login page reads
Better Auth's `better-auth.last_used_login_method` cookie after mount and shows
a **Last used** badge on the matching provider or on **Continue with email**.
The cookie is not copied into the database.

All paths below are relative to `/api/auth`. This inventory covers the
unauthenticated HTTP routes in Better Auth 1.7.29 and the configured plugins.

| Method and path                                    | Side effects and controls                                                                                                                                                                                                                                                                             |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| POST `/email-otp/send-verification-otp`            | Sends a sign-in code when `type` is `sign-in`. Requires Turnstile. Three requests per IP and path in 60 seconds. Known and unknown addresses get the same response and an email. Does not create the user. The sender throws for any other OTP type, so no mail goes out.                             |
| POST `/sign-in/email-otp`                          | Checks the code, then opens a session. Creates a verified user when the address is new. The code works once. A wrong code returns `INVALID_OTP`. After 3 wrong codes the next check returns `TOO_MANY_ATTEMPTS`. An expired code returns `OTP_EXPIRED`. Three requests per IP and path in 60 seconds. |
| POST `/send-verification-email`                    | Sends a verification link to an unverified account. Requires Turnstile. Unknown and verified addresses get the same response and no email. Changing email still uses this link for the new address.                                                                                                   |
| GET `/verify-email`                                | Completes an email verification with a signed, single-use token that expires after one hour. Uses the default rate limit.                                                                                                                                                                             |
| POST `/sign-in/social`                             | Starts OAuth or verifies a provider ID token. Three requests per IP and path in 10 seconds.                                                                                                                                                                                                           |
| GET/POST `/callback/:id`                           | Completes OAuth using provider proof and the OAuth state flow. Uses the default rate limit.                                                                                                                                                                                                           |
| GET `/get-session`, POST `/sign-out`, GET `/error` | Session lookup/refresh, session removal, or error redirect. No email or customer creation. Uses the default rate limit, except that `/get-session` has none.                                                                                                                                          |
| GET `/delete-user/callback`                        | Completes an account deletion from its confirmation email. Requires a session and that user's stored token. Redirects to Account settings without deleting while the account is the only owner of an organization. Uses the default rate limit.                                                       |
| POST `/stripe/webhook`                             | Requires a valid Stripe webhook signature. Has no rate limit.                                                                                                                                                                                                                                         |
| GET/POST `/oauth2/authorize`                       | Starts an MCP client's authorization. Needs PKCE (S256), a registered client and an allowed redirect URI. Without a session it redirects to `/login` with the signed request; it never grants anything without consent. 30 requests per IP in 60 seconds.                                             |
| POST `/oauth2/register`                            | Dynamic client registration, open without a session for MCP clients that predate metadata documents. Creates a public client row and grants nothing until a user consents. 5 requests per IP in 60 seconds.                                                                                           |
| POST `/oauth2/token`                               | Exchanges a one-time authorization code (with its PKCE verifier) or a refresh token. Reusing a code revokes what it issued, and a rotated refresh token is refused. 20 requests per IP in 60 seconds.                                                                                                 |
| POST `/oauth2/revoke`, `/oauth2/introspect`        | Require client authentication. 30 and 100 requests per IP in 60 seconds.                                                                                                                                                                                                                              |
| GET `/oauth2/userinfo`                             | Requires an access token with `openid`. 60 requests per IP in 60 seconds.                                                                                                                                                                                                                             |
| GET `/jwks`                                        | The public keys that sign MCP access tokens. Uses the default rate limit.                                                                                                                                                                                                                             |

The default rate limit is 100 requests per IP and path in 10 seconds. The email
OTP plugin tightens code send and code sign-in to 3 requests per IP and path in
60 seconds. Limits run before CAPTCHA verification, including on invalid and
missing-token requests.
Counters live in the `rate_limit` Postgres table, so every Worker isolate
shares them. Turnstile is required for every public email sender.

`cf-connecting-ip` is the only configured client IP header. Cloudflare supplies
this header in deployed Workers; caller-supplied `x-forwarded-for` values cannot
select a different bucket. Direct local requests without the header use Better
Auth's development loopback fallback.

The remaining organization, billing, account, and session-management endpoints
require a session and their applicable authorization checks. In particular,
`/organization/invite-member` requires organization permission before sending an
invitation, and only owners invite owners and admins. `/delete-user` emails a
confirmation link and is refused while the account is the only owner of an
organization. Subscription changes require account ownership or an organization
owner/admin role. `/change-email` also requires Turnstile, which runs before the
session check.

## Session cache

`session.cookieCache` keeps a signed copy of the session and user in a cookie for
five minutes, so most requests do not read the session from Postgres. A session
that was revoked, or whose user was deleted, keeps working for up to five minutes
where only the cookie is checked. These always read the database:

- Project access and roles, on every request.
- WebSocket upgrades, through `requestPrincipal`. Reading the database there also
  sets no cookie, which would make TanStack Start rebuild the 101 response and fail
  the upgrade.
- `/organization/*`, `/subscription/*`, and session
  revocation routes (`/revoke-session`, `/revoke-other-sessions`, `/revoke-sessions`),
  whose requests lose the cached cookie in `beforeAuth`.
- Better Auth's own account, email, and deletion endpoints.

## Disabled routes

`disabledPaths` keeps OAuth tokens on the server by disabling
`/get-access-token` and `/refresh-token`. It also disables the JWT plugin's
`/token`, and the plugin sets no `set-auth-jwt` header: a session JWT is
signed with the same key as MCP access tokens, so none is ever handed out.

## MCP endpoint

`POST /mcp` (`apps/web/src/lib/mcp`) serves Texfolia's remote MCP server.
Texfolia's own Better Auth server issues its tokens through the routes above.

- Every request needs an access token signed by `/jwks`, issued by
  `/api/auth`, unexpired, and bound to the `/mcp` resource. Anything else gets
  a 401 whose `WWW-Authenticate` header names the resource metadata. A token
  without `projects:read` gets a 403 `insufficient_scope`.
- A token acts as its user and never more. Every tool call reads the user's
  current project role from Postgres, as the app does. Without
  `projects:write`, no tool that changes anything is offered. A deleted
  account's tokens stop working at once. So do an app's after the user
  disconnects it in **Settings → Connections**, which deletes its consent and
  refresh tokens: every request checks the consent still exists.
- Each user gets 120 MCP requests a minute (the `MCP_REQUESTS` rate limit
  binding), counted before any tool runs. Compiles also pass through the same
  plan, fair-use and `COMPILE_LIMIT` checks as compiles in the app.
- Each user and OAuth client (one MCP token's app) may create 5 projects
  (`MCP_PROJECT_CREATES`) and start 20 compiles (`MCP_COMPILES`) a minute.
  Created projects get the same per-file and per-project storage limits as any
  other project.
- PDF links from `get_pdf` and `read_compile_logs` are bearer URLs: an
  HMAC-SHA-256 signature over the project, build and expiry, keyed with
  `BETTER_AUTH_SECRET`, valid for 15 minutes. Anyone holding one can download
  that build's PDF until then, even if the user loses access meanwhile;
  deleting the project ends it at once. Rotating the secret revokes all links.
- Client metadata documents (CIMD) are fetched by the Worker. Only HTTPS URLs on
  public host names are fetched, never IP addresses, internal names or the
  app's own host, and redirects are not followed. A Worker's fetch leaves from
  Cloudflare's network, which has no route to private addresses, so DNS that
  points elsewhere can't reach an internal service. The CIMD plugin also caps
  fetch size, time and rate.
- The discovery documents under `/.well-known/` are public and read-only.

## Turnstile configuration

`TURNSTILE_HOSTNAMES` is a comma-separated list of exact hostnames, without
schemes, ports, paths, or wildcards. Whitespace is trimmed and names are lowercased.
If the variable is absent, the hostname of `BETTER_AUTH_URL` is used. Empty or
malformed lists fail during auth configuration. Local development allows
`localhost`. The production value is configured under `env.production` in
`apps/web/wrangler.jsonc`.

Cloudflare's [test secrets](https://developers.cloudflare.com/turnstile/troubleshooting/testing/)
report hostname `example.com` and no action, so with one of them the server
skips both checks. Auth configuration fails if a test secret is set while
`BETTER_AUTH_URL` is not localhost.

Every token must report an allowed hostname and action `auth-email`. The auth
pages, account settings, and the server share the action constant in `roles.ts`.
Missing tokens, failed verification, missing/mismatched hostname or action,
duplicate/expired tokens, and provider outages fail before any email is sent.
Turnstile's Siteverify service enforces token expiry and single use.

Code requests return the same response body whether or not an account exists.
Both addresses receive a code. The account is created only when the code is
verified. CAPTCHA failures and rate-limit responses do not include account
information. These are response-body guarantees. Local tests do not establish
constant timing.

## Verification

From the repository root:

```sh
bun test apps/web/src/lib/auth.test.ts apps/web/src/lib/auth-abuse.test.ts
INTEGRATION_DATABASE_URL=... bun run --cwd apps/web test:mcp
```

`auth-abuse.test.ts` uses the production auth options, Better Auth's HTTP
handler, a memory adapter, captured email delivery, and mocked external
Turnstile/Stripe boundaries. It checks valid/missing/invalid tokens, hostname
and action enforcement, provider failures, generic responses, rate limits,
path normalization, one-time sign-in codes, attempt limits, and that creating
an account from a code never reaches Stripe. No external provider requests are
made.

`test:mcp` runs the MCP endpoint against Postgres: discovery, registration
(and its rate limit), consent, the token exchange, missing, foreign and
wrong-resource tokens, missing scopes, deleted accounts, and every tool for
editors, commenters, viewers, organization members and outsiders.
