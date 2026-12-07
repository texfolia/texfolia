# AI assistant

The managed LaTeX assistant: chat runs on Cloudflare AI Gateway through TanStack
AI, the tools the model can call on a project, saved threads, agent skills, and
the assistant panel. See [Configure the managed assistant](../../../../../docs/features/ai-assistant.md).

Import each module directly. Modules with `.server` in their name run only on
the server.

| Module                                                                             | Contents                                                                                                                                                                                                                                                                                                                                             |
| ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `schema.ts`, `threads.ts`                                                          | Client-safe contracts. Configuration: `aiConfigurationSchema`, `aiModelSchema`, `aiPreferencesSchema`, `maxOutputTokens`. Threads: `threadSchema` (with `visibility`, `mode`, `activeRun`), `threadListSchema`, `threadHistorySchema`, `threadActionSchema`, `storedMessageSchema`, `findingSourceSchema`. `AiError` (a refusal with an HTTP status) |
| `agent-room.server.ts`                                                             | `ProjectAgents` Durable Object (`AGENTS` binding): runs background TanStack AI sessions that survive client disconnects, buffers SSE chunks in SQLite for live shared streaming and reconnect, enforces per-project concurrency (`2`) and run duration (`5m`) limits, and accepts explicit cancellation                                              |
| `chat.server.ts`                                                                   | `aiAccess` (session, project access including `canWrite` and `canComment`, and payer), `runAssistant` (dispatches chat runs to `ProjectAgents`, runs one-shot Git commit messages in the Worker), `streamAssistantRun`, `cancelAssistantRun`, `assistantConfiguration`, `updateAiPreferences`, and request helpers                                   |
| `assistant.server.ts`                                                              | `assistantRequest` (checks the origin and access, then runs an operation) and `reconcileAssistant`                                                                                                                                                                                                                                                   |
| `tools.server.ts`, `research.server.ts`, `findings.server.ts`, `threads.server.ts` | `projectTools` (gated by role and mode capability table), scholarly search (`Crossref`, `arXiv`, `Semantic Scholar`) and reference lookup, shared `ai_finding` CRUD, anchored Yjs review comment tools, and `listAssistantThreads`, `readAssistantThread`, `manageAssistantThread`                                                                   |
| `gateway.server.ts`                                                                | AI Gateway access without the chat stack: `aiConfig`, `parseAiConfig`, `gatewayModels` (the catalog, cached for ten minutes), `gatewayRequestCost` (prices for reconciliation), and the `AiConfig` and `AiFetch` types                                                                                                                               |
| `#/routes/project/$projectId/-components/assistant/assistant-sidebar`              | `AssistantSidebar` (the chat panel and its history list) and its compositions of `@texfolia/ui` primitives next to it: `ModelSelector`, `PromptInput`, `Reasoning`, `Sources`, `Suggestion`, `Tool`                                                                                                                                                  |

## Boundaries

The feature depends on `@texfolia/db` (threads, messages, runs, preferences),
`#/lib/billing` (entitlements, reservations, reconciliation),
`#/lib/projects` (paths, search), `#/lib/git` (branch and action
schemas), `#/lib/compile` (compile jobs), `#/lib/storage` (source
encoding), `#/lib/auth` (the session type), and `@texfolia/ui`.

Usage metering stays in `#/lib/billing`. This feature reserves each model
request before sending it and supplies `gatewayRequestCost`, the price lookup
that `reconcileAiUsage` takes.

- `ProjectAgents` opens its own database client from `HYPERDRIVE` per run,
  checkpoints streamed replies every five seconds, saves the transcript and
  settles usage even when clients disconnect, and queues a reconciliation on
  `BACKGROUND` when pricing is not ready. `GET /api/ai/$projectId?threadId=...`
  reattaches to an active run's SSE stream, and `DELETE /api/ai/$projectId?threadId=...`
  cancels it explicitly.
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
