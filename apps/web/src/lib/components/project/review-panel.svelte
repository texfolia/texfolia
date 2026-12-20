<script lang="ts">
  import {
    Check,
    CheckCheck,
    FilePenLine,
    MessageSquare,
    MessageSquarePlus,
    RotateCcw,
    Trash2,
    X,
  } from "@lucide/svelte";
  import {
    SegmentedControl,
    SegmentedControlItem,
  } from "@ui-sdk/svelte/segmented-control";
  import { Toggle } from "@ui-sdk/svelte/toggle";

  import Button from "#lib/components/ui/button.svelte";
  import type { ProjectWorkspaceState } from "#lib/projects/workspace-state.svelte.ts";

  export type ReviewItem = {
    id: string;
    nodeId: string;
    path: string;
    kind: "comment" | "suggestion";
    status: "open" | "resolved" | "accepted" | "rejected";
    startLine: number;
    endLine?: number | null;
    quote?: string | null;
    replacement?: string | null;
    body: string;
    authorName: string;
    createdAt: string | Date;
    replies?: {
      id: string;
      body: string;
      authorName: string;
      createdAt: string | Date;
    }[];
  };

  let {
    workspace,
    threads = [] as ReviewItem[],
    onCreateReview,
    onResolveThread,
    onReopenThread,
    onAcceptSuggestion,
    onRejectSuggestion,
    onDeleteThread,
    onReplyThread,
  }: {
    workspace: ProjectWorkspaceState;
    threads?: ReviewItem[];
    onCreateReview: (payload: {
      nodeId: string;
      kind: "comment" | "suggestion";
      startLine: number;
      endLine: number;
      quote: string;
      replacement?: string;
      body: string;
    }) => Promise<void>;
    onResolveThread: (id: string) => Promise<void>;
    onReopenThread: (id: string) => Promise<void>;
    onAcceptSuggestion: (item: ReviewItem) => Promise<void>;
    onRejectSuggestion: (id: string) => Promise<void>;
    onDeleteThread: (id: string) => Promise<void>;
    onReplyThread?: (id: string, body: string) => Promise<void>;
  } = $props();

  let statusFilter = $state<"open" | "closed" | "all">("open");
  let thisFileOnly = $state(false);
  let draftBody = $state("");
  let draftReplacement = $state("");
  let replyDrafts = $state<Record<string, string>>({});

  const openCount = $derived(threads.filter((t) => t.status === "open").length);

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

  async function submitDraft(e: SubmitEvent) {
    e.preventDefault();
    const draft = workspace.draftReview;
    if (!draft) return;
    if (draft.kind === "comment" && !draftBody.trim()) return;
    await onCreateReview({
      nodeId: draft.nodeId,
      kind: draft.kind,
      startLine: draft.line,
      endLine: draft.endLine,
      quote: draft.quote,
      replacement: draft.kind === "suggestion" ? draftReplacement : undefined,
      body: draftBody.trim() || "Suggested edit",
    });
    draftBody = "";
    draftReplacement = "";
    workspace.draftReview = null;
  }
</script>

<div class="bg-background flex h-full min-h-0 flex-col p-3">
  <div class="flex shrink-0 flex-wrap items-center gap-2 pb-2">
    <SegmentedControl
      aria-label="Filter status"
      value={statusFilter}
      onValueChange={(v) => {
        if (v === "open" || v === "closed" || v === "all") statusFilter = v;
      }}
    >
      <SegmentedControlItem value="open"
        >Open ({openCount})</SegmentedControlItem
      >
      <SegmentedControlItem value="closed">Closed</SegmentedControlItem>
      <SegmentedControlItem value="all">All</SegmentedControlItem>
    </SegmentedControl>

    {#if workspace.activeFileNode}
      <Toggle
        pressed={thisFileOnly}
        onPressedChange={(p) => {
          thisFileOnly = p;
        }}
        class="border-border data-[pressed]:bg-pressed h-7 rounded-md border px-2 text-xs"
      >
        This file
      </Toggle>

      {#if workspace.canReview}
        <Button
          type="button"
          size="sm"
          variant="outline"
          class="ms-auto"
          onclick={() => {
            const node = workspace.activeFileNode;
            if (!node) return;
            workspace.draftReview = {
              kind: "comment",
              nodeId: node.id,
              path: node.path,
              line: 1,
              endLine: 1,
              from: 0,
              to: 0,
              quote: "",
            };
          }}
        >
          <MessageSquarePlus class="size-3.5" aria-hidden="true" />
          <span>New comment</span>
        </Button>
      {/if}
    {/if}
  </div>

  {#if workspace.draftReview}
    {const draft = $derived(workspace.draftReview)}
    <form
      class="border-border bg-chrome-panel mb-3 shrink-0 space-y-2 rounded-lg border p-2.5 text-xs"
      onsubmit={submitDraft}
    >
      <div class="flex items-center gap-1.5 font-medium">
        {#if draft.kind === "suggestion"}
          <FilePenLine class="text-warning size-3.5" aria-hidden="true" />
        {:else}
          <MessageSquare class="text-info size-3.5" aria-hidden="true" />
        {/if}
        <span class="truncate">{draft.path}</span>
        <span class="text-muted-foreground">L{draft.line}</span>
      </div>

      {#if draft.quote}
        <pre
          class="bg-muted/60 max-h-20 overflow-auto rounded p-1.5 font-mono text-[11px]">{draft.quote}</pre>
      {/if}

      {#if draft.kind === "suggestion"}
        <textarea
          bind:value={draftReplacement}
          rows={2}
          aria-label="Suggested replacement"
          placeholder="Suggested replacement…"
          class="border-border bg-background focus:ring-ring w-full rounded border p-1.5 font-mono text-xs outline-none focus:ring-2"
        ></textarea>
      {/if}

      <textarea
        bind:value={draftBody}
        rows={2}
        required={draft.kind === "comment"}
        aria-label="Comment body"
        placeholder={draft.kind === "suggestion"
          ? "Explain this suggestion (optional)…"
          : "Write a comment…"}
        class="border-border bg-background focus:ring-ring w-full rounded border p-1.5 text-xs outline-none focus:ring-2"
      ></textarea>

      <div class="flex justify-end gap-1.5">
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onclick={() => {
            workspace.draftReview = null;
          }}
        >
          Cancel
        </Button>
        <Button type="submit" size="sm">
          {draft.kind === "suggestion" ? "Submit suggestion" : "Post comment"}
        </Button>
      </div>
    </form>
  {/if}

  <div class="min-h-0 flex-1 overflow-auto">
    {#if filtered.length === 0}
      <p class="text-muted-foreground py-6 text-center text-xs">
        No review threads match this filter.
      </p>
    {:else}
      <ul aria-label="Review threads" class="space-y-2.5">
        {#each filtered as item (item.id)}
          <li
            class="rounded-lg border p-2.5 text-xs {workspace.selectedAnnotationId ===
            item.id
              ? 'border-primary bg-accent/40'
              : 'border-border bg-chrome-panel'}"
          >
            <button
              type="button"
              class="flex w-full items-center gap-1.5 text-left"
              onclick={() => {
                workspace.selectedAnnotationId = item.id;
                workspace.revealSource(item.path, item.startLine);
              }}
            >
              {#if item.kind === "suggestion"}
                <FilePenLine
                  class="text-warning size-3.5 shrink-0"
                  aria-hidden="true"
                />
              {:else}
                <MessageSquare
                  class="text-info size-3.5 shrink-0"
                  aria-hidden="true"
                />
              {/if}
              <span class="min-w-0 flex-1 truncate font-medium"
                >{item.path}</span
              >
              <span class="text-muted-foreground shrink-0 tabular-nums">
                L{item.startLine}{item.endLine &&
                item.endLine !== item.startLine
                  ? `–${item.endLine}`
                  : ""}
              </span>
              <span
                class="bg-muted rounded px-1.5 py-0.5 text-[10px] capitalize"
              >
                {item.status}
              </span>
            </button>

            <div class="text-muted-foreground mt-1 text-[11px]">
              {item.authorName}
            </div>

            {#if item.kind === "suggestion" && item.quote}
              <div class="mt-2 space-y-1 font-mono text-[11px]">
                <div
                  class="bg-destructive/10 rounded px-1.5 py-0.5 line-through"
                >
                  {item.quote}
                </div>
                <div class="bg-success/10 rounded px-1.5 py-0.5">
                  {item.replacement || "(delete)"}
                </div>
              </div>
            {:else if item.quote}
              <blockquote
                class="border-border text-muted-foreground mt-1.5 border-s-2 ps-2 font-mono text-[11px]"
              >
                {item.quote}
              </blockquote>
            {/if}

            <p class="mt-2 leading-relaxed whitespace-pre-wrap">{item.body}</p>

            {#if item.replies && item.replies.length > 0}
              <div class="border-border/70 mt-2 space-y-1.5 border-t pt-2">
                {#each item.replies as reply (reply.id)}
                  <div class="bg-background/70 rounded p-1.5">
                    <div class="text-muted-foreground text-[10px] font-medium">
                      {reply.authorName}
                    </div>
                    <p class="mt-0.5 whitespace-pre-wrap">{reply.body}</p>
                  </div>
                {/each}
              </div>
            {/if}

            <div
              class="border-border/60 mt-2.5 flex flex-wrap items-center gap-1 border-t pt-2"
            >
              {#if item.kind === "suggestion" && item.status === "open" && workspace.canWrite}
                <Button
                  type="button"
                  size="sm"
                  onclick={() => onAcceptSuggestion(item)}
                >
                  <Check class="size-3" aria-hidden="true" />
                  <span>Accept</span>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onclick={() => onRejectSuggestion(item.id)}
                >
                  <X class="size-3" aria-hidden="true" />
                  <span>Reject</span>
                </Button>
              {/if}

              {#if item.status === "open"}
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onclick={() => onResolveThread(item.id)}
                >
                  <CheckCheck class="size-3" aria-hidden="true" />
                  <span>Resolve</span>
                </Button>
              {:else}
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onclick={() => onReopenThread(item.id)}
                >
                  <RotateCcw class="size-3" aria-hidden="true" />
                  <span>Reopen</span>
                </Button>
              {/if}

              <Button
                type="button"
                size="sm"
                variant="ghost"
                class="text-destructive ms-auto"
                onclick={() => onDeleteThread(item.id)}
              >
                <Trash2 class="size-3" aria-hidden="true" />
              </Button>
            </div>

            {#if workspace.canReview && onReplyThread}
              <form
                class="mt-2 flex items-center gap-1.5"
                onsubmit={async (e) => {
                  e.preventDefault();
                  const txt = (replyDrafts[item.id] ?? "").trim();
                  if (!txt) return;
                  replyDrafts[item.id] = "";
                  await onReplyThread(item.id, txt);
                }}
              >
                <input
                  type="text"
                  bind:value={replyDrafts[item.id]}
                  placeholder="Reply…"
                  class="border-border bg-background focus:ring-ring h-7 min-w-0 flex-1 rounded border px-2 text-xs outline-none focus:ring-1"
                />
                <Button type="submit" size="sm" variant="outline">Reply</Button>
              </form>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}
  </div>
</div>
