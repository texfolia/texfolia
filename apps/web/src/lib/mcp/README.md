# MCP server

Texfolia's remote [Model Context Protocol](https://modelcontextprotocol.io)
server. MCP clients reach a user's projects at `POST /mcp` with an OAuth access
token from Texfolia's own Better Auth server. User guide:
[MCP clients](../../../../docs/content/docs/%28guide%29/mcp.md). Abuse controls:
[Public auth abuse protection](../../../../../docs/operations/auth-abuse-protection.md#mcp-endpoint).

| Module                                                    | Contents                                                                                                                                                      |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `oauth.ts`                                                | The scopes (`projects:read`, `projects:write`), `mcpResource`, and `createClientMetadataFetch`, the Worker's transport for client metadata documents (CIMD)   |
| `handler.server.ts`                                       | `handleMcpRequest`: verifies the token, applies the per-user rate limit, and serves the request with the MCP SDK's `createMcpHandler`                         |
| `server.ts`                                               | `createMcpServer`: the tools, each checking the user's current project role                                                                                   |
| `metadata.server.ts`                                      | `serveOAuthMetadata`: the discovery documents under `/.well-known/`                                                                                           |
| `consent.ts`                                              | What the consent page shows, and the scopes it grants                                                                                                         |
| `connected-apps.server.ts`, `connected-apps.functions.ts` | The **Settings → Connections** list: `listConnectedApps`, `disconnectApp` (deletes the consent and tokens), and `isConnected`, which every MCP request checks |
| `consent.functions.ts`                                    | `getConsentRequest`, which verifies the signed authorization request for the consent page at `/oauth/consent`                                                 |

## Authorization

`createAuth` (`#/lib/auth`) adds Better Auth's `mcp()` plugin (the OAuth 2.1
provider, bound to the `/mcp` resource), `cimd()` and `jwt()`. Access tokens are
JWTs that `requireMcpAuth` checks against the instance's own keys: signature,
issuer `<BETTER_AUTH_URL>/api/auth`, audience `<BETTER_AUTH_URL>/mcp`, expiry and
`projects:read`.

- **Sign-in and consent.** `/oauth2/authorize` sends a signed-out user to
  `/login` with the signed request in the query. `oauthProviderClient` in
  `#/lib/auth-client` sends it back with the email-code or provider sign-in,
  and Better Auth continues to `/oauth/consent`, which asks once per client and
  scope set.
- **Clients.** Clients that publish a metadata document (CIMD, MCP 2026-07-28)
  need no registration. Older clients register themselves at
  `/oauth2/register`, which is open, rate limited, and grants nothing until
  the user consents. Both are public PKCE clients.
- **Workers.** Better Auth is built per request, so the resource row is seeded
  once per isolate (`resourceSeedScope: "process"`). The CIMD transport can't
  pin DNS on Workers; see `createClientMetadataFetch` for why its checks are
  enough there.
- **Signing keys** live in the `jwks` table, encrypted with
  `BETTER_AUTH_SECRET`. After changing the secret, delete the table's rows:
  Better Auth makes a new key, and every MCP client signs in again.
- **Disconnecting** an app deletes its consent and tokens. Access tokens are
  JWTs nothing can recall, so `handleMcpRequest` refuses any whose consent is
  gone, with an `invalid_token` challenge that sends the client to sign in.
- **Refresh tokens** rotate, and a rotated one is never accepted again
  (`refreshTokenReuseInterval: 0`).

## Tools

Tools take a `projectId` from `list_projects`. Each call locks the project for
read and checks the user's role, as the app does: editors edit and compile,
commenters comment, viewers read. A token without `projects:write` is offered
no tool that changes anything. File and compile tools run the in-app
assistant's `projectTools` (`#/lib/ai/tools.server`) for the token's user, so
paths, size limits, conflict checks and compile admission are the same.
`add_comment` anchors a new thread in the file's live text through the
collaboration room's `commentAnchor`.

A response may still be streaming after the request's database connection
closes, so tools get their own connection, closed when the response body ends.

## Verification

`bun run --cwd apps/web test:mcp` connects with the MCP SDK's client and runs
the OAuth flow and every tool against Postgres. Set `INTEGRATION_DATABASE_URL`
to a test database with the schema pushed.
