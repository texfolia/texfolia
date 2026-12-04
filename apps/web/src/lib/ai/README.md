# AI assistant

The managed LaTeX assistant: chat runs on Cloudflare AI Gateway through TanStack
AI, the tools the model can call on a project, saved threads, agent skills, and
the assistant panel. See [Configure the managed assistant](../../../../../docs/features/ai-assistant.md).

Import each module directly. Modules with `.server` in their name run only on
the server.

| Module                                                                | Contents                                                                                                                                                                                                                                                                             |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `schema.ts`, `threads.ts`                                             | Client-safe contracts. Configuration: `aiConfigurationSchema`, `aiModelSchema`, `aiPreferencesSchema`, `maxOutputTokens`. Threads: `threadSchema`, `threadListSchema`, `threadHistorySchema`, `threadActionSchema`, `storedMessageSchema`. `AiError` (a refusal with an HTTP status) |
| `chat.server.ts`                                                      | `aiAccess` (session, project access, and payer), `runAssistant` (streamed runs and Git commit messages), `assistantConfiguration`, `updateAiPreferences`, and the request helpers `checkAiOrigin`, `readAiBody`, `aiErrorResponse`                                                   |
| `assistant.server.ts`                                                 | `assistantRequest` (checks the origin and access, then runs an operation) and `reconcileAssistant`                                                                                                                                                                                   |
| `tools.server.ts`, `threads.server.ts`                                | `projectTools`, the tools the model can call; `listAssistantThreads`, `readAssistantThread`, `manageAssistantThread`                                                                                                                                                                 |
| `gateway.server.ts`                                                   | AI Gateway access without the chat stack: `aiConfig`, `parseAiConfig`, `gatewayModels` (the catalog, cached for ten minutes), `gatewayRequestCost` (prices for reconciliation), and the `AiConfig` and `AiFetch` types                                                               |
| `#/routes/project/$projectId/-components/assistant/assistant-sidebar` | `AssistantSidebar` (the chat panel and its history list) and its compositions of `@texfolia/ui` primitives next to it: `ModelSelector`, `PromptInput`, `Reasoning`, `Sources`, `Suggestion`, `Tool`                                                                                  |

## Boundaries

The feature depends on `@texfolia/db` (threads, messages, runs, preferences),
`#/lib/billing` (entitlements, reservations, reconciliation),
`#/lib/projects` (paths, search), `#/lib/git` (branch and action
schemas), `#/lib/compile` (compile jobs), `#/lib/storage` (source
encoding), `#/lib/auth` (the session type), and `@texfolia/ui`.

Usage metering stays in `#/lib/billing`. This feature reserves each model
request before sending it and supplies `gatewayRequestCost`, the price lookup
that `reconcileAiUsage` takes.

- `runAssistant` opens its own database client from `HYPERDRIVE`, because the
  reply stream outlives the request handler, and rechecks the session before
  every model request. It keeps the Worker running with `waitUntil` until a run
  is saved and settled, even when the client leaves, and queues a
  reconciliation on `BACKGROUND` when pricing isn't ready.
- `aiConfig` in `gateway.server.ts` reads the Gateway and meter secrets;
  `parseAiConfig` checks them.
- `editor.ts`'s `AssistantEditor` lists and opens files, undoes changes, and
  hands over requests from the editor. The workspace's `use-assistant-editor`
  builds it. `revert.ts` reads the changes of tool calls and finds them in the
  current text.

`list_skills` finds skills and `AGENTS.md` files; their bodies enter the context
only when the model reads them.

`assistant.functions.ts` exposes configuration, thread management, usage
refresh, and commit message generation. `assistant.server.ts` applies the
project access checks. `/api/ai/$projectId` streams chat replies.

## Checks

```sh
bun test apps/web/src/lib/ai
```

Integration coverage is in `apps/web`: `test:ai-assistant`, `test:ai-billing`, and
`test:compile-route` (the assistant's compile tool).
