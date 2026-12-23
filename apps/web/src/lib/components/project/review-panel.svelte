<script lang="ts">
  import { Check, RotateCcw, Trash2, X } from "@lucide/svelte";

  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Empty from "#lib/components/ui/empty/index.ts";
  import * as Field from "#lib/components/ui/field/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import * as ScrollArea from "#lib/components/ui/scroll-area/index.ts";
  import * as SegmentedControl from "#lib/components/ui/segmented-control/index.ts";
  import { Textarea } from "#lib/components/ui/textarea/index.ts";
  import { Toggle } from "#lib/components/ui/toggle/index.ts";
  import { saveProject } from "#lib/projects/build.ts";
  import type { ProjectWorkspaceState } from "#lib/projects/workspace-state.svelte.ts";
  import { remoteErrorMessage } from "#lib/remote-error.ts";
  import { projectReviews, updateReview } from "#lib/review/reviews.remote.ts";

  import styles from "./project-panels.module.css";

  let { workspace }: { workspace: ProjectWorkspaceState } = $props();

  const reviews = $derived(projectReviews(workspace.projectId));
  const threads = $derived(reviews.current ?? []);
  let statusFilter = $state("open");
  let thisFileOnly = $state(false);
  let draftBody = $state("");
  let draftReplacement = $state("");
  let replyDrafts = $state<Record<string, string>>({});

  const openCount = $derived(threads.filter((t) => t.status === "open").length);

  const filterOptions = $derived([
    { value: "open", label: `Open (${openCount})` },
    { value: "closed", label: "Closed" },
    { value: "all", label: "All" },
  ]);

  const filtered = $derived(
    threads.filter((t) => {
      if (statusFilter === "open" && t.status !== "open") return false;
      if (statusFilter === "closed" && t.status === "open") return false;
      if (
        thisFileOnly &&
        workspace.activeFileNode &&
        t.nodeId !== workspace.activeFileNode.id
      ) {
        return false;
      }
      return true;
    }),
  );

  async function change(operation: Parameters<typeof updateReview>[0]) {
    try {
      await updateReview(operation);
      workspace.statusText = "";
      return true;
    } catch (cause) {
      workspace.statusText = remoteErrorMessage(
        cause,
        "Could not update the review",
      );
      return false;
    }
  }

  function decide(
    threadId: string,
    action: "resolve" | "reject" | "reopen" | "delete",
  ) {
    return change({ projectId: workspace.projectId, threadId, action });
  }

  async function accept(thread: (typeof threads)[number]) {
    // The server checks the suggestion against the saved revision.
    if (
      workspace.buffers[thread.nodeId]?.dirty &&
      !(await saveProject(workspace))
    )
      return;
    const { projectId } = workspace;
    if (await change({ projectId, threadId: thread.id, action: "accept" }))
      workspace.statusText = "Suggestion applied";
  }

  async function submitDraft(event: SubmitEvent) {
    event.preventDefault();
    const { draftReview: draft, projectId } = workspace;
    if (!draft) return;
    const { kind, ...anchor } = draft;
    const body = draftBody.trim();
    if (kind === "comment" && !body) return;
    const saved = await change(
      kind === "comment"
        ? { ...anchor, projectId, action: "comment", body }
        : {
            ...anchor,
            projectId,
            action: "suggest",
            body: body || "Suggested edit",
            suggestedText: draftReplacement,
          },
    );
    if (!saved) return;
    draftBody = "";
    draftReplacement = "";
    workspace.draftReview = null;
  }

  async function submitReply(event: SubmitEvent, threadId: string) {
    event.preventDefault();
    const body = (replyDrafts[threadId] ?? "").trim();
    if (!body) return;
    const { projectId } = workspace;
    if (await change({ projectId, threadId, action: "reply", body }))
      replyDrafts = { ...replyDrafts, [threadId]: "" };
  }
</script>

<div class={styles.panel}>
  <div
    class={styles.panelBody}
    style="border-bottom: 1px solid var(--border); padding-block: 0.5rem"
  >
    <div class={styles.inlineRow} style="justify-content: space-between">
      <SegmentedControl.Root
        aria-label="Filter status"
        bind:value={statusFilter}
      >
        {#each filterOptions as option (option.value)}
          <SegmentedControl.Item value={option.value}>
            {option.label}
          </SegmentedControl.Item>
        {/each}
      </SegmentedControl.Root>

      {#if workspace.activeFileNode}
        <Toggle
          variant="outline"
          size="sm"
          bind:pressed={thisFileOnly}
          aria-label="Filter to current file"
        >
          This file
        </Toggle>
      {/if}
    </div>
  </div>

  <ScrollArea.Root class={styles.panelScroll}>
    <ScrollArea.Viewport>
      <ScrollArea.Content>
        <div class={styles.stack} style="padding: 0.25rem">
          {#if workspace.draftReview}
            <form
              onsubmit={submitDraft}
              style="border: 1px solid var(--border); border-radius: var(--radius-xl); background-color: var(--card); padding: 0.75rem; display: flex; flex-direction: column; gap: 0.5rem"
            >
              <div
                style="display: flex; align-items: center; justify-content: space-between"
              >
                <Badge variant="info" size="sm">
                  {workspace.draftReview.kind === "suggestion"
                    ? "New suggestion"
                    : "New comment"}
                </Badge>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label="Cancel draft"
                  onclick={() => {
                    workspace.draftReview = null;
                  }}
                >
                  <X aria-hidden="true" />
                </Button>
              </div>
              {#if workspace.draftReview.quote}
                <pre
                  style="margin: 0; padding: 0.375rem 0.5rem; border-radius: var(--radius-md); background-color: var(--muted); font-size: 0.75rem; overflow-x: auto">{workspace
                    .draftReview.quote}</pre>
              {/if}
              {#if workspace.draftReview.kind === "suggestion"}
                <Field.Root>
                  <Field.Label>Replacement</Field.Label>
                  <Textarea
                    size="sm"
                    rows={2}
                    bind:value={draftReplacement}
                    placeholder="Proposed LaTeX replacement…"
                  />
                </Field.Root>
              {/if}
              <Field.Root>
                <Field.Label>Note</Field.Label>
                <Textarea
                  size="sm"
                  rows={2}
                  bind:value={draftBody}
                  required={workspace.draftReview.kind === "comment"}
                  placeholder="Write a comment…"
                />
              </Field.Root>
              <div
                style="display: flex; justify-content: flex-end; gap: 0.375rem"
              >
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onclick={() => {
                    workspace.draftReview = null;
                  }}
                >
                  Cancel
                </Button>
                <Button type="submit" size="xs">Post</Button>
              </div>
            </form>
          {/if}

          {#if filtered.length === 0}
            <Empty.Root>
              <Empty.Header>
                <Empty.Title>No review items</Empty.Title>
                <Empty.Description>
                  Select text in the editor to leave a comment or propose a
                  LaTeX suggestion.
                </Empty.Description>
              </Empty.Header>
            </Empty.Root>
          {:else}
            {#each filtered as item (item.id)}
              {const path = $derived(
                workspace.filesById.get(item.nodeId)?.path ?? "Deleted file",
              )}
              {const line = $derived(item.startLine ?? 1)}
              {const [comment, ...replies] = $derived(item.comments)}
              <article
                style="border: 1px solid var(--border); border-radius: var(--radius-xl); background-color: var(--card); padding: 0.75rem; display: flex; flex-direction: column; gap: 0.5rem"
              >
                <div
                  style="display: flex; align-items: center; justify-content: space-between; gap: 0.5rem"
                >
                  <button
                    type="button"
                    class={styles.rowButton}
                    style="padding: 0; width: auto"
                    onclick={() => workspace.revealSource(path, line)}
                  >
                    <span style="font-weight: 600">{item.authorName}</span>
                    <Badge variant="secondary" size="sm">
                      {path}:{line}
                    </Badge>
                  </button>
                  <Badge
                    variant={item.status === "open"
                      ? "info"
                      : item.status === "accepted" || item.status === "resolved"
                        ? "success"
                        : "secondary"}
                    size="sm"
                  >
                    {item.status}
                  </Badge>
                </div>

                {#if item.quote}
                  <pre
                    style="margin: 0; padding: 0.375rem 0.5rem; border-radius: var(--radius-md); background-color: var(--muted); font-size: 0.75rem; overflow-x: auto">{item.quote}</pre>
                {/if}

                <p
                  style="font-size: 0.8125rem; line-height: 1.5; white-space: pre-wrap"
                >
                  {comment?.body}
                </p>

                {#if replies.length > 0}
                  <div
                    style="border-top: 1px solid var(--border); padding-top: 0.5rem; display: flex; flex-direction: column; gap: 0.375rem"
                  >
                    {#each replies as rep (rep.id)}
                      <div style="font-size: 0.75rem">
                        <strong>{rep.authorName}</strong>: {rep.body}
                      </div>
                    {/each}
                  </div>
                {/if}

                <div
                  style="display: flex; flex-wrap: wrap; align-items: center; gap: 0.375rem"
                >
                  {#if item.status === "open"}
                    {#if item.kind === "suggestion" && workspace.canWrite}
                      <Button
                        type="button"
                        size="xs"
                        onclick={() => accept(item)}
                      >
                        <Check aria-hidden="true" />
                        <span>Accept</span>
                      </Button>
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onclick={() => decide(item.id, "reject")}
                      >
                        <X aria-hidden="true" />
                        <span>Reject</span>
                      </Button>
                    {:else}
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onclick={() => decide(item.id, "resolve")}
                      >
                        <Check aria-hidden="true" />
                        <span>Resolve</span>
                      </Button>
                    {/if}
                  {:else}
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      onclick={() => decide(item.id, "reopen")}
                    >
                      <RotateCcw aria-hidden="true" />
                      <span>Reopen</span>
                    </Button>
                  {/if}
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="ghost"
                    aria-label="Delete thread"
                    onclick={() => decide(item.id, "delete")}
                  >
                    <Trash2 aria-hidden="true" />
                  </Button>
                </div>

                {#if item.status === "open"}
                  <form
                    style="display: flex; gap: 0.375rem"
                    onsubmit={(event) => submitReply(event, item.id)}
                  >
                    <Input
                      size="sm"
                      placeholder="Reply…"
                      aria-label="Reply to thread"
                      value={replyDrafts[item.id] ?? ""}
                      onValueChange={(v) => {
                        replyDrafts = { ...replyDrafts, [item.id]: v };
                      }}
                    />
                    <Button type="submit" size="sm" variant="outline"
                      >Reply</Button
                    >
                  </form>
                {/if}
              </article>
            {/each}
          {/if}
        </div>
      </ScrollArea.Content>
    </ScrollArea.Viewport>
    <ScrollArea.Scrollbar orientation="vertical" />
  </ScrollArea.Root>
</div>
