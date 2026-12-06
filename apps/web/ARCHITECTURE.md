# Product app architecture

Reference notes for the product app: how each feature stores data, where its
code lives, and how to verify it. Start with the [README](README.md) to run the app.

## Authentication

Sign-in follows Better Auth's
[TanStack Start](https://better-auth.com/docs/integrations/tanstack) and
[Drizzle](https://better-auth.com/docs/adapters/drizzle) setup:

- `src/lib/auth.ts` is the one `betterAuth({...})` configuration.
- `src/routes/api/auth/$.ts` is the catch-all handler.
- `src/lib/auth-client.ts` is the React client.
- `src/lib/auth.functions.ts` reads the session in server functions and route
  guards. `/projects` and `/settings` redirect to `/login` without one.

People sign in with GitHub, GitLab, Google or Microsoft, or with a 6-digit email
code. There is no separate sign-up: the first sign-in creates the account. The
login page shows which method was used last, from a cookie only. Organization
roles, teams and their audit log are Better Auth hooks in
`src/lib/organizations/organization-auth.ts`, outside the sign-in path.

### Settings

`bun run dev` and the auth setup in `src/lib/auth.ts` refuse to start without these
(`src/lib/auth-env.ts`), because the app would otherwise start and fail only
when someone signs in. On localhost, OAuth providers are optional: leave both of
a provider's settings empty and its button says the provider is unavailable.
Everywhere else all four are required. Setting only one of a provider's two
values is always an error.

| Variable                                         | Value                                                                                     |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| `BETTER_AUTH_SECRET`                             | `openssl rand -base64 32`; a different one per environment                                |
| `BETTER_AUTH_URL`                                | The app origin: `http://localhost:3000` locally, `https://app.texfolia.com` in production |
| `TURNSTILE_SECRET`, `VITE_TURNSTILE_SITE_KEY`    | Cloudflare Turnstile keys. `.env.example` has the test keys, which only work on localhost |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`       | A GitHub OAuth app                                                                        |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`       | A Google OAuth client                                                                     |
| `GITLAB_CLIENT_ID`, `GITLAB_CLIENT_SECRET`       | A GitLab application                                                                      |
| `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET` | A Microsoft Entra app registration                                                        |

Register each provider's callback URL as `<BETTER_AUTH_URL>/api/auth/callback/<provider>`,
for example `http://localhost:3000/api/auth/callback/github` and
`https://app.texfolia.com/api/auth/callback/github`. Sign-in emails go through the
`EMAIL` binding; locally, Cloudflare writes each one to a file and logs its path.

### Departures from Better Auth's defaults

| Setting                                                                                                              | Why                                                                                                                                                                                                                                                                                                               |
| -------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| One auth instance per isolate (`sharedAuth`), with each request's database set by `withAuthRequest` (`src/start.ts`) | A Worker can't share a Postgres connection between requests, but building an instance per request cost a few milliseconds of CPU. The instance reads the request's lazily opened pool, and hooks keep their before/after state per request.                                                                       |
| Required settings checked at startup                                                                                 | NAT-559: without `apps/web/.env`, the app started and every sign-in returned 500.                                                                                                                                                                                                                                 |
| `session.cookieCache` for 5 minutes                                                                                  | Most requests then skip the session query. The `before` hook drops the cached cookie on `/organization/*`, `/subscription/*` and session revocation, so those endpoints read the database. WebSocket upgrades read with `disableCookieCache` and `disableRefresh`, since a 101 response can't carry `Set-Cookie`. |
| `rateLimit.storage: "database"`, off for `/get-session` and `/stripe/webhook`                                        | Worker isolates don't share memory, so in-memory counters reset per isolate. Session reads are frequent and cheap; Stripe's deliveries share a few IPs and are verified by signature.                                                                                                                             |
| `advanced.ipAddress.ipAddressHeaders: ["cf-connecting-ip"]`                                                          | The client address Cloudflare sets, used by rate limits.                                                                                                                                                                                                                                                          |
| Turnstile `captcha` on email-sending endpoints                                                                       | Stops sign-in codes being sent to strangers. Cloudflare's test secrets return no hostname or action, so with them the hostname and action checks are skipped, and `createAuth` throws if `BETTER_AUTH_URL` isn't localhost.                                                                                       |
| `emailOTP` with `storeOTP: "hashed"`                                                                                 | A leaked database row must not sign anyone in. Codes for other OTP types are never sent.                                                                                                                                                                                                                          |
| `disabledPaths`                                                                                                      | Access tokens are only read on the server (Git), and there are no passwords to reset.                                                                                                                                                                                                                             |
| `account.encryptOAuthTokens`                                                                                         | Git integrations keep provider tokens.                                                                                                                                                                                                                                                                            |
| Stripe plugin with `createCustomerOnSignUp: false`                                                                   | Unverified sign-ups must not create Stripe customers; checkout does.                                                                                                                                                                                                                                              |
| `Clear-Site-Data: "cache"` on sign-out and account deletion                                                          | Browsers keep private build files that the next person must not find.                                                                                                                                                                                                                                             |
| `drizzleAdapter` from `relations-v2` with `advanced.database.joins`                                                  | The schema uses Drizzle's v2 relations, and Better Auth loads related rows with joins instead of separate queries.                                                                                                                                                                                                |
| `mcp()`, `cimd()` and `jwt()` (see [`src/lib/mcp`](src/lib/mcp/README.md))                                           | Texfolia is the OAuth server for its own MCP endpoint. `/token` is disabled and no `set-auth-jwt` header is set, so session JWTs, signed with the access tokens' key, are never issued. Open client registration, `refreshTokenReuseInterval: 0`, and `resourceSeedScope: "process"` are explained there.         |

Better Auth's other defaults apply as documented, including cookie names and
attributes, state checks on OAuth callbacks, and account linking for verified
emails. A callback whose state doesn't match the browser's attempt ends on
Better Auth's `/api/auth/error` page. A provider error returns to `/login`.

### Verification

`bun run --cwd apps/web test:sign-in` signs up with an email code in Chromium
against `bun run dev` and real Postgres. It refreshes, signs out and signs in
again, checks that `/projects` and `/settings` redirect while signed out, and
follows the GitHub button to the provider, with only GitHub configured. It also
checks that the dev server refuses to start without sign-in settings. Like
every database suite, it needs only the local Postgres (`bun run infra:start`);
see [Integration test databases](#integration-test-databases). It needs network access for Turnstile's
test keys. `test:login` covers the page's error states with mocked responses.

See [Public auth abuse protection](../../docs/operations/auth-abuse-protection.md) for the
enabled routes, CAPTCHA policy, rate limits, and verification commands.

## Projects

See [Projects dashboard](../../docs/features/projects.md) for creation flows, private tags,
client-side table behavior, and verification.

Project CRUD, file-tree nodes, paths, metadata, search, and owner/organization
access live in [`#/lib/projects`](src/lib/projects/README.md). The
feature's bound modules add collaborator and share-link grants, build
invalidation, collaboration cleanup, and review-comment versions.

## Project source storage

Saved text and binary files live in the web Worker's `SOURCES` R2 bucket, indexed
by `project_node.object_key` and `size_bytes`. Keys are
`projects/{projectId}/sources/{uuid}-{sha256}`. Object keys, uploads, limits, and the garbage
queue live in [`#/lib/storage`](src/lib/storage/README.md); access
checks, build invalidation, and collaboration cleanup live in `#/lib/projects`. Collaborative text edits persist automatically.
**Save** (Cmd/Ctrl+S) waits for merged text to reach R2, then submits the
acknowledged source snapshot as a cached build while **Compile after saving** is
on (the default). **Save without compiling** (Cmd/Ctrl+K S) only persists,
**Save & compile** (Cmd/Ctrl+Shift+B) always compiles, and **Clean build**
discards the cache. See [keyboard shortcuts](../../docs/features/settings.md#keyboard-shortcuts).
Uploads use the same storage and quota checks. Text uploads (including `.bib`)
remain editable; binary sources can be downloaded, exported, and compiled.

Source names and full paths follow the [project path policy](../../docs/architecture/source-paths.md).
Creation, uploads, and renames check the assembled path before storage. Renaming
keeps file contents and collaboration documents.

Owners and editor collaborators can write. Viewer collaborators can read and
export. Text edits merge through the project's collaboration object.
Limits are 10 MiB per file and 50 MiB per active project, using actual UTF-8 or
binary byte counts.

Postgres and R2 cannot share a distributed transaction, and no transaction stays
open during an R2 or Durable Object call. Each write checks access, uploads the
immutable object, then locks the project row, checks access, version, and
aggregate quota again, and commits `object_key`, `size_bytes`, and `updated_at`
together. A failed R2 write leaves metadata unchanged. A failed SQL commit can
leave an unreferenced object, never a committed pointer to an object that was not
uploaded. [`#/lib/storage`](src/lib/storage/README.md#collection) describes how
writes and collection stay apart without sharing a lock across R2 calls.

Each write that replaces or deletes a source also records the old key in the
`source_garbage` table, in the same transaction. This covers saves, collaboration
saves, Git checkouts and pulls, node deletion, permanent project deletion, and
account/organization cascades (via `deletionNotice`). Rolled-back uploads delete
their unique keys immediately. The web Worker's hourly scheduled handler
(`17 * * * *`) reads only `source_garbage`: it deletes keys queued for over an
hour that no live node references, and removes the queue rows. The run's cost
depends on recent changes, not bucket size. Reads look up keys in a short
transaction and read the objects afterward; the hour before collection keeps
replaced versions readable.

On open, sources come from the server. Collaborative edits use the Yjs
IndexedDB cache described below.

### Real-time collaboration

The web Worker exports `ProjectCollaboration`, with one SQLite-backed Durable
Object named by `projectId`. Each text file has a Yjs document. A workspace opens
a document's WebSocket and IndexedDB cache only while something needs it: an open
tab or Markdown preview, the Comments panel for commented files, or an edit to an
unopened file, such as adding a reference. A document that is no longer needed
saves any unacknowledged edits and then disconnects. If it is offline, it stays
live until it can save them.

Closed files follow their saved sources. When the metadata poll reports a new
version, the workspace loads it, so search, the outline, analysis, and export
cover every file. They include unsaved edits from open files, and from closed
files whose edits are not saved yet. Other people's edits to a file you have not
opened appear after the room saves them, usually within about four seconds.
Binary files retain their existing source-storage path.

The room, protocol, browser cache, and drafts live in
[`#/lib/collaboration`](src/lib/collaboration/README.md).
Its `ProjectCollaboration` Durable Object (`src/lib/collaboration/room.ts`) uses
the app's project lock, share links, build invalidation, and Git. The
`/api/collaboration` route and the `y-codemirror.next` editor binding stay here.

Open workspaces fetch `/api/projects/:projectId/metadata` after each two-second
refresh interval, on focus, and on reconnect. Each request checks current project
access under the same database lock as source writes. Snapshots contain the file
tree, saved source versions, and write permission. Reconciliation preserves
optimistic writes, Yjs documents, tabs, selections, and offline caches. Deleted
text files leave the tree, but their open panels remain read-only so you can copy
local text. Revoked sessions stop receiving metadata and retain their local drafts.

Compile and export refresh metadata before collecting sources. Export checks the
snapshot again before creating the ZIP and asks you to retry if files changed.
Compile saves first, then sends only the main file and a digest of the tree and
saved versions. The authenticated compile route passes the build coordinator the
project's saved engine and the current version of the saved sources, and the
compiler reads those sources from Postgres and R2 itself. A stale session
therefore cannot omit new files or restore deleted files in the build.

The compile client lives in [`#/lib/compile`](src/lib/compile/README.md).
`src/lib/compile/route.ts` binds it to auth, billing, the project aggregate,
and the `ProjectBuilds` Durable Object.

Compile POSTs reserve `X-Compilation-Id` atomically in Postgres. The stored SHA-256
digest covers the authenticated user, project, main file, metadata version,
clean-build flag, and editor headers. Matching retries return
202 with the existing status and preview URLs without submitting again. They omit
accepted revisions so the client reconciles through the authenticated GET route,
including after an uncertain compiler response. Reusing an ID with different
inputs, another user, or an older job without a digest returns a generic 409.
Each retry rechecks session and project write access.

Apply the schema with `bun run db:push` locally. For production, follow the
[baseline migration setup](../../docs/operations/database-deployment.md#prepare-the-baseline-at-launch).
Run the route's Postgres regression check with:

```sh
bun run --cwd apps/web test:compile-route
```

The check runs the production POST and GET handlers with signed sessions,
Postgres, local R2, and the build coordinator. Only the compiler and a lost
coordinator response are fixtures. It covers concurrent and completed retries,
request conflicts, lost responses, authorization, share links, compile timelines
and history, stale builds, status reconciliation, and compiling with the
project's saved engine.

`y-codemirror.next` binds the editor, remote selections, and user cursors to Yjs.
Undo affects the local user's edits. Formatting keeps the existing minimal-diff
path. The WebSocket route authenticates the session and checks the request
origin. The object checks current project permissions on every message. Viewer
clients receive changes and publish presence; the server rejects their document
updates. Presence names and colors come from the authenticated session.
Cursors are shared per file. The online count covers the whole project, because
the room sends each tab the list of people with any file open.

The object journals accepted Yjs updates in SQLite before broadcasting. At 64
updates or 256 KiB of journal data per file, it replaces the snapshot and deletes
the journal. Snapshots retain the CRDT identities needed by offline clients.
Encoded Yjs state is capped at 20 MiB, including CRDT metadata; text retains its
10 MiB source limit. Snapshots and updates use 1 MiB SQLite chunks to stay below
the per-row storage limit.
Compaction does not reset the document or discard offline merge history.

An alarm writes merged text to R2 after two seconds, through the same project
lock, quotas, and content-addressed keys as other sources. Failed writes remain
dirty in SQLite and retry, at first after five seconds and at most every five
minutes. Save waits for this write, and compile uses the acknowledged merged text.
Edits do not wait for it: each file has its own queue, and saving happens outside
it. The project's build coordinator receives source-change notifications.

A file leaves memory when nobody has it open and it is saved, or when it is open
but unused for five minutes. An object with no sockets and no unsaved edits plans
no alarm, so it stays asleep.

Moving a project to the trash closes its sockets and keeps its documents, so a
restored project has the CRDT identities that comments and offline edits use.
Edits accepted before that are still saved.
Permanent project deletion and recursive file deletion notify the collaboration object after the SQL
transaction commits. Cleanup removes snapshots, journals, and their chunks,
destroys cached documents, and closes affected sockets. Accepted dirty edits are
discarded when their source is deleted; they cannot recreate the source.

Deleting files sets `cleanup_requested_at` on the room's `project_collaboration`
row in the same transaction, and the room clears it when their documents are gone.
The hourly source sweep reaches rooms that still have it set, and rooms whose
project no longer exists, even when a room has never saved an R2 source. It leaves
every other room asleep. Registrations survive account and organization cascades.
Failed cleanup or SQL acknowledgement leaves the row for the next sweep. The
registry is part of the Drizzle schema.

WebSockets use the hibernation API. Attachments retain file identity and presence
across eviction. Automatic ping/pong responses do not wake the object. On wake,
the object restores each document from its snapshot and journal. It reconciles
any interrupted source commit before accepting further edits. Pending writes
remain editable if saving failed, including when the project exceeded its quota.

Editors cache Yjs updates in IndexedDB, scoped by user, project, and file. After
the first synchronization, editing can continue offline. Reconnect exchanges
state vectors and merges missing updates in both directions. Reloading the page
also restores cached updates. Edits the server has not acknowledged are marked in
local storage, so the next session merges them without the file being opened.
Caches from before those markers are each checked once. The first open of an uncached file needs a server
connection. Keep the page open until connected if the browser cannot use
IndexedDB. Viewer clients do not load writable caches.

### Live access revocation

Collaboration rooms and build coordinators cache each connected user's access in
memory, so edits, cursor updates, build events, and progressive PDF chunks do not
query Postgres. Paths that change access notify both through `invalidateAccess`.
Sharing changes notify it inside the revoking
transaction. The next delivery to that user then waits on the revocation's locks
and sees the committed change. Organization member removal and leaving notify
every registered room and every build coordinator of the organization after
Better Auth commits. Deleting an account or an organization notifies every project
it could reach. Moving a project to the trash and transferring it notify
them too. Failed notifications are retried twice. Permanent project
and file deletion close sockets through source cleanup. Eviction clears the cache.

Build events are hibernatable WebSockets from the project's build coordinator. A
PDF that loses its reader's access ends early. Failure to verify access also
closes a socket or stream.

A periodic check is the backstop when a notification fails. Cached access expires
after 60 seconds in collaboration rooms and build coordinators, so a revoked user
can receive updates for up to that long, plus database time and runtime
scheduling. A room checks everyone connected in one transaction, ten seconds
before that. Collaboration uses a durable alarm so checks continue after
hibernation. The alarm
also reconciles open documents with sources saved outside collaboration. Revoked
WebSockets close with code `1008`. Compile streams close and cancel their upstream
reader. Reconnects use the normal authenticated routes and reject removed users.

Personal collaborators downgraded to viewers keep read access, but cannot submit
edits. Organization members keep project access when their organization role
changes. Removing membership revokes that access. Edits accepted before removal
remain in the collaboration journal and still flush to source storage.

### Local development and rollout

The R2 binding in `wrangler.jsonc` uses Wrangler's local simulation during
`bun run dev`. No R2 credentials are required locally, and local bucket data is
stored under `.wrangler/state`. The local bucket is `texfolia-sources-local`.
Production uses `texfolia-sources` under `env.production`. Provision the production
bucket before deploying and enable the configured hourly cron. Vite disables
remote bindings, and local database and compiler URLs must use loopback hosts.

On the first `bun run dev` after the local bucket rename, the startup script
copies existing emulated sources into `texfolia-sources-local`. It preserves the
old local bucket, skips files already in the new bucket, and records completion
under `.wrangler/state/v3`. Later starts do not restore files you have deleted.

Apply the schema change before deploying the Worker. Local `bun run db:push`
updates the constraint that allows text nodes to reference R2 objects.
For a new database at launch, use the reviewed baseline. For an existing database,
prepare and review an upgrade against its actual schema. Follow the
[Neon and Hyperdrive deployment guide](../../docs/operations/database-deployment.md).

Run from the repository root against an isolated, schema-initialized database:

```sh
bun run apps/web/test/source-storage.ts
```

This uses the configured R2 binding with isolated temporary local storage and
real Postgres. It tests text/binary round trips, byte counts, authorization,
stale versions, rollback, deduplication, garbage collection, recursive deletion,
and concurrent aggregate quotas. Build invalidation calls are best-effort and reach a fixture in this
standalone check. CI runs this check after applying the database schema.

To check uploads in the rendered workspace, start the compiler with
`bun run dev:compiler` and run:

```sh
bun run --cwd apps/web playwright install chromium
bun run --cwd apps/web test:workspace-upload
```

This separate browser check mounts the production workspace, uploads a PNG,
compiles it with the real compiler, and renders the PDF with PDF.js without navigation or
reload. It also checks uploads that have never been opened, rejected upload and
deletion rollback, compile retries, text initialization, and hash-only binary
transport. Authenticated RPCs, source storage, collaboration responses, and build
events use an in-memory network fixture. This check needs no database or R2 and
runs separately from `bun test` and CI.

Run the collaboration integration suite against the same isolated test database:

```sh
bun run --cwd apps/web playwright install chromium
bun run --cwd apps/web test:collaboration
```

The suite runs the production collaboration object in workerd, with local R2,
SQLite, and real Postgres. Isolated Chromium contexts exercise the production
client and CodeMirror binding. It covers concurrent and offline edits, reconnect
and reload recovery, read-only viewers, permission changes, named cursors,
formatting, local undo, hibernation, snapshot compaction, and persisted sources.
The test entry point invokes the production collaboration and compile GET routes
with signed Better Auth sessions stored in Postgres. A builds fixture supplies
controlled build events and progressive PDF chunks through the production live
channel, and asserts that they run no Postgres queries. Revocation cases cover personal
collaborators and organization members, including idle sockets after hibernation,
role changes, denied reconnects, viewer access, and persistence of accepted edits.
They also assert that edits and cursor updates run no Postgres queries.
Deletion cases inspect actual SQLite tables, R2 objects, and SQL metadata after
project and recursive file deletion, owner cascades, and retries following SQLite
and Postgres failures. They also check dirty edits, idle clean rooms, chunk
rollback, memory cache removal, socket closure, and deletion during GC.
CI installs Chromium and runs this suite with the database checks. Set
`CHECK_COLLABORATION_LATENCY=1` to include a warm local propagation check against
the 200 ms target. This check times edit dispatch through the receiving
CodeMirror update; it does not measure deployed latency.

## Editor libraries

The editor uses `@texfolia/codemirror-lang-latex`, on the Lezer parser from `@texfolia/latex`, for parsing, highlighting, folding, indentation, completion, and syntax diagnostics. [`language.ts`](src/lib/editor/latex/language.ts) combines its completion source with project labels, citations, file paths, and package commands. A single linter merges syntax diagnostics with project and compiler diagnostics so neither replaces the other. Compiler diagnostics come from the compiler, which reads each build's whole log with its Go parser ([source](../compiler/internal/latexlog)) and returns them with the build; the app stores them with the job, and [`diagnostics.ts`](src/lib/compile/diagnostics.ts) maps them to the toolchain's shared diagnostics format (`@texfolia/latex`) before the editor shows them. Jumps between source lines and the PDF use `@texfolia/synctex` ([source](../../packages/synctex/src/synctex.ts)), which reads the build's SyncTeX file; [`synctex.ts`](src/lib/editor/latex/synctex.ts) limits it to project files.

Syntax linting runs in open editors and reports to the workspace Problems panel. The analysis worker checks references, citations, and missing files across the project. File-local checks for references, bibliography declarations, and package imports are disabled in project editors because those declarations can live in another file. Document-environment checks are disabled to support included fragments.

Editor-owned linting uses the package's public `EditorView` API. Keeping syntax linting in the analysis worker would require a fabricated editor view, so the integration does not use that approach.

`@texfolia/fmt` (tex-fmt compiled to WebAssembly) formats documents in the formatting worker (`src/lib/editor/latex/format.worker.ts`). Formatting retains minimal edits, isolated undo, and rejection of results after the source changes. Vite bundles the package's WebAssembly binary with the worker, so no assets need copying.

**Settings > Appearance** previews UIW themes across the app and editor on hover
or keyboard focus. In the editor, Settings opens as a dialog with a sidebar. Theme selection
edits a draft; Apply saves it, Save saves and closes, and Cancel discards it.
Appearance is saved per account in this browser. Follow system uses GitHub Light
and GitHub Dark. See [Themes](../../docs/features/themes.md) for storage and migration.

Run `bun run test`, `bun run typecheck`, and `bun run format:check` to check the integration. Completion tests exercise the installed language extension together with project suggestions.

## Personal accounts and organizations

Organization setup follows the [Better Auth organization plugin](https://better-auth.com/docs/plugins/organization)
and [Stripe organization billing](https://better-auth.com/docs/plugins/stripe#using-with-organizations) documentation.
The organization configuration lives in [`src/lib/auth.ts`](src/lib/auth.ts). Plans, checkout, the portal,
webhooks, entitlements, and AI metering are exposed by [`#/lib/billing`](src/lib/billing/README.md);
the `/settings/billing` route, its server function, and the billing UI stay in the app.
Auth tables and relations, including organizations, are generated into
`packages/db/src/auth-schema.ts` from the auth configuration.

Personal accounts work without an organization. Existing projects remain owned by users,
and selecting an organization does not transfer personal projects or subscriptions.
Use `authClient.organization.setActive({ organizationId: null })` to clear the active organization.

Invitations use the existing email service and link to `/accept-invitation/$invitationId`.
Set `BETTER_AUTH_URL` to the web app's public URL. Recipients must sign in with their
verified invitation email address and explicitly accept the invitation.

Personal billing uses the default `customerType: "user"`. For organization billing,
pass `customerType: "organization"` and the organization's ID as `referenceId` to
`authClient.subscription` methods. Only current owners and admins can access organization billing.
Each organization has its own Stripe customer ID.

Generate the auth schema from the repository root:

```sh
bun run auth:schema
```

The same command is available from `apps/web`. It only generates the TypeScript
schema in `packages/db`; it does not connect to Postgres, apply migrations, or
require service credentials. The CLI version matches the installed Better Auth
version and should be updated with it.

After configuring `packages/db/.env`, apply the schema from the repository root:

```sh
bun run --cwd packages/db db:push
```

## Styling

Use Tailwind classes on components. `src/styles.css` contains imports, font setup,
theme tokens, and the Dockview `@utility` that maps app tokens to library variables.
Keep handwritten selector rules out of the stylesheet. Runtime theme values and
CodeMirror styles use their libraries' APIs. Vendor stylesheets remain imported
by the components that need them.

`bun run check:repo` from the repository root checks this policy and local doc links.
The production asset check verifies generated CSS and copied worker assets.

## Deploy to Cloudflare Workers

Deployment remains deferred until the first production launch. Follow
[Set up Neon and Hyperdrive](../../docs/operations/database-deployment.md) to provision
resources, review and apply migrations, configure secrets, and build for the
intended environment. Use the repository's installed Wrangler version.

Run `bun run deploy` from the repository root to deploy production. The deploy
script passes `--env production`, and the web build selects
`CLOUDFLARE_ENV=production`. The compiler is not a Worker: deploy its image from
`apps/compiler` wherever it runs, then set the web app's `COMPILER_URL` in
`wrangler.jsonc` to its https address and its token with
`wrangler secret put COMPILER_TOKEN --env production`. Locally, `COMPILER_URL`
defaults to `http://localhost:8080` and the token to `local_compiler_token`.
After changing bindings, run `bun run cf:typegen` to refresh their TypeScript types.

The [standalone docs app](../docs/README.md) deploys separately to `docs.texfolia.com`.

Bindings are configured in `wrangler.jsonc`. See
[Wrangler configuration](https://developers.cloudflare.com/workers/wrangler/configuration/).

## Integration test databases

Suites that need Postgres call `testDatabase()` from `test/test-database.ts`.
With nothing set, each test process creates its own database on the local
development server (`DATABASE_URL`'s server, or the compose `db` service's
loopback default), pushes the current schema into it, and drops it on exit.
Databases left by a killed run are dropped after six hours. Nothing to
configure, and a run never touches the development database.

`INTEGRATION_DATABASE_URL` can still name a prepared database. Either way the
server must be on loopback and the database name must contain `test`, so a
production URL can't receive test writes. If the local server rejects the
compose credentials, its data volume predates them; the error says how to
recreate it.

## Routing and verification

File-based routes live in `src/routes`. Generate `src/routeTree.gen.ts` with
`bun run --cwd apps/web generate-routes` from the repository root. Auth requests
use `/api/auth/$`; unknown paths use the root route's not-found component.

Run the complete workspace metadata check against an isolated test database:

```sh
bun run --cwd apps/web test:workspace-metadata
```

This builds and serves the production app in workerd with real Postgres, local R2,
and the collaboration Durable Object. Two Chromium sessions use signed Better
Auth cookies, production loaders, and authenticated RPC and API routes. The check
covers creation, folders, binary uploads and version changes, delayed snapshots,
changes during compilation, stale compile submissions, ZIP contents, editor
selection, offline recovery after reload, and personal and organization access
revocation. A builds fixture holds jobs open so metadata changes can occur
during a build. CI runs this check after applying the database schema.

## Managed AI assistant

The assistant lives in [`#/lib/ai`](src/lib/ai/README.md). In it,
`aiConfig` in `gateway.server.ts` reads the secrets and `assistant.server.ts` binds the
assistant to project access, node operations, collaboration, Git, and the compile
route. The `/api/ai/$projectId` route is under `src/routes`.

See [Configure the managed assistant](../../docs/features/ai-assistant.md) for Gateway
credentials, the Stripe usage meter, spend controls, reconciliation, and tests.
