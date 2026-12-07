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

Tools take a `projectId` from `list_projects` or `create_project`. Each call locks the project for
read and checks the user's role, as the app does: editors edit and compile,
commenters comment, viewers read. A token without `projects:write` is offered
no tool that changes anything. File and compile tools run the in-app
assistant's `projectTools` (`#/lib/ai/tools.server`) for the token's user, so
paths, size limits, conflict checks and compile admission are the same.
`add_comment` anchors a new thread in the file's live text through the
collaboration room's `commentAnchor`.

- **`create_project`** builds the project with `createProjectFromFiles`
  (`#/lib/projects/project-import.server`), the same path as importing files
  in the app, from a built-in starter, the given files, or a blank `main.tex`.
  It checks the owner's plan storage limits, gives a repeated name a
  `(2)` suffix, and, with an `organizationId`, creates the project in an
  organization the user is a member of.
- **`write_files`** runs `writeProjectFiles`
  (`#/lib/projects/write-files.server`): every path is checked first, files
  whose SHA-256 matches their saved object key are skipped, existing text files
  are saved through the collaboration room's `saveSource`, and binary files
  are replaced in storage under the project lock with the usual quota check.
  Skipping unchanged files keeps the compiler's warm slot from fetching them
  again: it fetches only hashes it doesn't hold.
- **PDF and SyncTeX links.** `get_pdf` and a succeeded `read_compile_logs`
  return a URL from `signPdfLink` (`#/lib/compile/pdf-link`):
  `/api/pdf/<project>/<job>` with an expiry 15 minutes out and an HMAC-SHA-256
  signature keyed with `BETTER_AUTH_SECRET`. Passing `includeSynctex: true`
  also returns a `synctex` link from `signSynctexLink` to
  `/api/synctex/<project>/<job>` (signed with its own purpose so PDF and
  SyncTeX signatures are not interchangeable). The URL is the credential; the
  routes need no session. They refuse expired or altered links, links that
  would outlive one issued now, and builds whose project was deleted. Rotating
  the secret ends every link.
- **Rate limits.** Besides `MCP_REQUESTS` (per user), `MCP_PROJECT_CREATES`
  (5 a minute) and `MCP_COMPILES` (20 a minute) count `create_project` and
  `compile` calls per user and OAuth client, so one app can't use up another's
  share. Compiles also pass the app's plan and fair-use checks.
- **Request size.** `createMcpHandler` accepts bodies up to 16 MiB
  (`maxMcpRequestBytes`), room for one largest source file as base64.

A response may still be streaming after the request's database connection
closes, so tools get their own connection, closed when the response body ends.

## Verification

`bun run --cwd apps/web test:mcp` connects with the MCP SDK's client and runs
the OAuth flow and every tool against a throwaway database on the local
Postgres (`bun run infra:start`).
