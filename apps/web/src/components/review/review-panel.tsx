import {
  Bot,
  Check,
  CheckCheck,
  FilePenLine,
  MessageSquare,
  MessageSquarePlus,
  RotateCcw,
  Trash2,
  X,
} from "@lucide/solid";
import { Field, FieldLabel } from "@ui-sdk/solid/field";
import { Textarea } from "@ui-sdk/solid/textarea";
import { Toggle } from "@ui-sdk/solid/toggle";
import { createMemo, createSignal, For, lazy, Loading, Show } from "solid-js";

import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "~/components/ui/segmented-control";
import {
  createProjectCommentThread,
  removeProjectCommentThread,
  replyProjectCommentThread,
  resolveProjectCommentThread,
} from "~/data/projects/comments";
import {
  acceptProjectSuggestion,
  createProjectSuggestion,
  rejectProjectSuggestion,
} from "~/data/projects/suggestions";
import type { ProjectCommentThreadItem } from "~/lib/comments/schema";
import { renderMarkdown } from "~/lib/markdown";
import { useProject } from "~/providers/project-provider";

import markdown from "~/styles/markdown.module.css";

const CommentEditor = lazy(() => import("~/components/review/comment-editor"));

type StatusFilter = "open" | "closed" | "all";
type ScopeFilter = "all" | "file";

function formatTimestamp(ms: number) {
  const date = new Date(ms);
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function lineLabel(thread: ProjectCommentThreadItem) {
  if (!thread.startLine) return null;
  if (!thread.endLine || thread.endLine === thread.startLine)
    return `L${thread.startLine}`;
  return `L${thread.startLine}–${thread.endLine}`;
}

export function ReviewPanel() {
  const project = useProject();
  const [statusFilter, setStatusFilter] = createSignal<StatusFilter>("open");
  const [scopeFilter, setScopeFilter] = createSignal<ScopeFilter>("all");
  const [draftBody, setDraftBody] = createSignal("");
  const [draftSuggestion, setDraftSuggestion] = createSignal("");
  const [draftInitKey, setDraftInitKey] = createSignal<string | null>(null);
  const [replyBodies, setReplyBodies] = createSignal<Record<string, string>>(
    {},
  );
  const [busyId, setBusyId] = createSignal<string | null>(null);
  const [error, setError] = createSignal<string | null>(null);

  const activeFile = createMemo(() => {
    const id = project.activePanelId();
    if (!id) return undefined;
    const file = project.filesById().get(id);
    return file?.kind === "text" ? file : undefined;
  });

  const syncedDraft = createMemo(() => {
    const draft = project.reviewDraft();
    if (!draft) {
      if (draftInitKey() !== null) {
        setDraftInitKey(null);
        setDraftBody("");
        setDraftSuggestion("");
      }
      return null;
    }
    const key = `${draft.nodeId}:${draft.kind}:${draft.anchor?.fromOffset ?? ""}:${draft.anchor?.toOffset ?? ""}:${draft.anchor?.quote ?? ""}`;
    if (draftInitKey() !== key) {
      setDraftInitKey(key);
      setDraftBody("");
      setDraftSuggestion(
        draft.kind === "suggestion" ? (draft.anchor?.quote ?? "") : "",
      );
    }
    return draft;
  });

  const filteredThreads = createMemo(() => {
    const filter = statusFilter();
    const scope = scopeFilter();
    const currentFileId = activeFile()?.id;
    return project.reviewThreads().filter((thread) => {
      if (scope === "file" && currentFileId && thread.nodeId !== currentFileId)
        return false;
      if (filter === "open") return thread.status === "open";
      if (filter === "closed") return thread.status !== "open";
      return true;
    });
  });

  const openCount = createMemo(
    () => project.reviewThreads().filter((t) => t.status === "open").length,
  );

  async function submitDraft(event?: SubmitEvent) {
    event?.preventDefault();
    const draft = syncedDraft();
    if (!draft) return;
    if (draft.kind === "comment" && !draftBody().trim()) {
      setError("Comment cannot be empty.");
      return;
    }
    setError(null);
    setBusyId("draft");
    try {
      const created =
        draft.kind === "suggestion"
          ? await createProjectSuggestion({
              projectId: project.id,
              nodeId: draft.nodeId,
              body: draftBody().trim() || undefined,
              quote: draft.anchor?.quote ?? "",
              contextBefore: draft.anchor?.contextBefore ?? null,
              contextAfter: draft.anchor?.contextAfter ?? null,
              fromOffset: draft.anchor?.fromOffset ?? null,
              toOffset: draft.anchor?.toOffset ?? null,
              startLine: draft.anchor?.startLine ?? null,
              endLine: draft.anchor?.endLine ?? null,
              suggestedText: draftSuggestion(),
            })
          : await createProjectCommentThread({
              projectId: project.id,
              nodeId: draft.nodeId,
              body: draftBody().trim(),
              quote: draft.anchor?.quote ?? null,
              contextBefore: draft.anchor?.contextBefore ?? null,
              contextAfter: draft.anchor?.contextAfter ?? null,
              fromOffset: draft.anchor?.fromOffset ?? null,
              toOffset: draft.anchor?.toOffset ?? null,
              startLine: draft.anchor?.startLine ?? null,
              endLine: draft.anchor?.endLine ?? null,
            });
      project.clearReviewDraft();
      setDraftBody("");
      setDraftSuggestion("");
      await project.refreshReviewThreads();
      project.selectReviewThread(created.id);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not save review item.",
      );
    } finally {
      setBusyId(null);
    }
  }

  async function submitReply(threadId: string, event?: SubmitEvent) {
    event?.preventDefault();
    const body = (replyBodies()[threadId] ?? "").trim();
    if (!body) return;
    setError(null);
    setBusyId(threadId);
    try {
      await replyProjectCommentThread({
        projectId: project.id,
        threadId,
        body,
      });
      setReplyBodies((prev) => ({ ...prev, [threadId]: "" }));
      await project.refreshReviewThreads();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not post reply.");
    } finally {
      setBusyId(null);
    }
  }

  async function toggleResolve(thread: ProjectCommentThreadItem) {
    setError(null);
    setBusyId(thread.id);
    try {
      await resolveProjectCommentThread({
        projectId: project.id,
        threadId: thread.id,
        resolved: thread.status === "open",
      });
      await project.refreshReviewThreads();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not update comment thread.",
      );
    } finally {
      setBusyId(null);
    }
  }

  async function handleAccept(thread: ProjectCommentThreadItem) {
    setError(null);
    setBusyId(thread.id);
    try {
      await project.saveSources();
      await acceptProjectSuggestion({
        projectId: project.id,
        threadId: thread.id,
      });
      await Promise.all([
        project.refreshReviewThreads(),
        project.refreshFiles(),
      ]);
      project.setStatus("Suggestion applied.");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not apply suggestion.",
      );
    } finally {
      setBusyId(null);
    }
  }

  async function handleReject(thread: ProjectCommentThreadItem) {
    setError(null);
    setBusyId(thread.id);
    try {
      await rejectProjectSuggestion({
        projectId: project.id,
        threadId: thread.id,
      });
      await project.refreshReviewThreads();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not reject suggestion.",
      );
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(thread: ProjectCommentThreadItem) {
    setError(null);
    setBusyId(thread.id);
    try {
      await removeProjectCommentThread({
        projectId: project.id,
        threadId: thread.id,
      });
      await project.refreshReviewThreads();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete thread.");
    } finally {
      setBusyId(null);
    }
  }

  function jumpToThread(thread: ProjectCommentThreadItem) {
    project.selectReviewThread(thread.id);
    if (thread.path) {
      project.revealSource(thread.path, thread.startLine ?? 1);
    }
  }

  return (
    <div class="flex min-h-0 flex-1 flex-col gap-3">
      <div class="flex flex-wrap items-center justify-between gap-1.5">
        <SegmentedControl
          aria-label="Filter status"
          value={statusFilter()}
          onValueChange={(next) => {
            if (next === "open" || next === "closed" || next === "all")
              setStatusFilter(next);
          }}
        >
          <SegmentedControlIndicator />
          <SegmentedControlItem value="open">
            Open ({openCount()})
          </SegmentedControlItem>
          <SegmentedControlItem value="closed">Closed</SegmentedControlItem>
          <SegmentedControlItem value="all">All</SegmentedControlItem>
        </SegmentedControl>
        <div class="flex items-center gap-1">
          <Show when={activeFile()}>
            <Toggle
              pressed={scopeFilter() === "file"}
              onPressedChange={(pressed) =>
                setScopeFilter(pressed ? "file" : "all")
              }
              class="border-border text-muted-foreground hover:bg-hover hover:text-foreground data-pressed:bg-pressed data-pressed:text-foreground rounded border px-2 py-1 text-xs"
            >
              This file
            </Toggle>
          </Show>
          <Show when={project.state.canReview && activeFile()}>
            {(file) => (
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  project.startReviewDraft({
                    nodeId: file().id,
                    path: file().path,
                    kind: "comment",
                  })
                }
              >
                <MessageSquarePlus aria-hidden="true" class="size-3.5" />
                New comment
              </Button>
            )}
          </Show>
        </div>
      </div>

      <Show when={error()}>
        {(message) => (
          <p
            role="alert"
            class="border-destructive/40 bg-destructive/10 text-destructive rounded border px-2.5 py-1.5 text-xs"
          >
            {message()}
          </p>
        )}
      </Show>

      <Show when={syncedDraft()}>
        {(draft) => (
          <form
            class="border-border bg-background flex flex-col gap-2 rounded-md border p-2.5"
            onSubmit={(event) => void submitDraft(event)}
          >
            <div class="flex items-center justify-between gap-2 text-xs">
              <span class="flex items-center gap-1.5 font-medium">
                <Show
                  when={draft().kind === "suggestion"}
                  fallback={
                    <MessageSquare class="size-3.5" aria-hidden="true" />
                  }
                >
                  <FilePenLine class="size-3.5" aria-hidden="true" />
                </Show>
                {draft().kind === "suggestion"
                  ? "New suggestion"
                  : "New comment"}
              </span>
              <span class="text-muted-foreground truncate">
                {draft().path}
                {draft().anchor?.startLine
                  ? `:${draft().anchor!.startLine}`
                  : ""}
              </span>
            </div>
            <Show when={draft().anchor?.quote}>
              {(quote) => (
                <pre class="bg-muted/50 max-h-24 overflow-auto rounded px-2 py-1 font-mono text-xs whitespace-pre-wrap">
                  {quote()}
                </pre>
              )}
            </Show>
            <Show when={draft().kind === "suggestion"}>
              <Field name="suggestedText" class="flex flex-col gap-1 text-xs">
                <FieldLabel class="text-muted-foreground">
                  Suggested replacement
                </FieldLabel>
                <Textarea
                  rows={3}
                  autoResize
                  class="border-border bg-chrome-panel focus:ring-primary w-full rounded border px-2 py-1.5 font-mono text-xs focus:ring-1 focus:outline-none"
                  value={draftSuggestion()}
                  onValueChange={setDraftSuggestion}
                />
              </Field>
            </Show>
            <Loading
              fallback={
                <Textarea
                  rows={2}
                  aria-label={
                    draft().kind === "suggestion"
                      ? "Suggestion explanation"
                      : "Review comment"
                  }
                  placeholder={
                    draft().kind === "suggestion"
                      ? "Explain why (optional)…"
                      : "Write a review comment…"
                  }
                  class="border-border bg-chrome-panel focus:ring-primary w-full rounded border px-2 py-1.5 text-xs focus:ring-1 focus:outline-none"
                  value={draftBody()}
                  onValueChange={setDraftBody}
                />
              }
            >
              <CommentEditor
                value={draftBody()}
                ariaLabel={
                  draft().kind === "suggestion"
                    ? "Suggestion explanation"
                    : "Review comment"
                }
                placeholder={
                  draft().kind === "suggestion"
                    ? "Explain why (optional)…"
                    : "Write a review comment…"
                }
                disabled={busyId() === "draft"}
                onInput={(next) => setDraftBody(next)}
                onSubmit={() => void submitDraft()}
              />
            </Loading>
            <div class="flex justify-end gap-1.5">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={busyId() === "draft"}
                onClick={() => project.clearReviewDraft()}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={busyId() === "draft"}>
                {draft().kind === "suggestion"
                  ? "Submit suggestion"
                  : "Post comment"}
              </Button>
            </div>
          </form>
        )}
      </Show>

      <Show
        when={filteredThreads().length > 0}
        fallback={
          <p class="text-muted-foreground py-4 text-center text-xs">
            {project.reviewLoading()
              ? "Loading review items…"
              : "No comments or suggestions here yet."}
          </p>
        }
      >
        <ul class="flex flex-col gap-2" aria-label="Review threads">
          <For each={filteredThreads()}>
            {(thread) => {
              const isSelected = () =>
                project.selectedReviewThreadId() === thread.id;
              const isAuthor = () => thread.authorId === project.userId;
              const isBusy = () => busyId() === thread.id;
              const line = () => lineLabel(thread);
              const locationLabel = () =>
                `${thread.path ?? "Deleted file"}${line() ? ` ${line()}` : ""}`;
              return (
                <li
                  class={[
                    "flex flex-col gap-2 rounded-md border p-2.5 text-xs transition-colors",
                    isSelected()
                      ? "border-primary bg-background"
                      : "border-border bg-background/70",
                  ]}
                >
                  <div class="flex items-start justify-between gap-2">
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Jump to ${locationLabel()}`}
                      class="h-auto min-w-0 flex-1 flex-col items-start gap-0.5 p-0 text-left hover:bg-transparent hover:underline"
                      onClick={() => jumpToThread(thread)}
                    >
                      <span class="flex w-full items-center gap-1.5 font-medium">
                        <Show
                          when={thread.kind === "suggestion"}
                          fallback={
                            <MessageSquare
                              class="text-info size-3.5 shrink-0"
                              aria-hidden="true"
                            />
                          }
                        >
                          <FilePenLine
                            class="text-warning size-3.5 shrink-0"
                            aria-hidden="true"
                          />
                        </Show>
                        <span class="truncate">
                          {thread.path ?? "Deleted file"}
                        </span>
                        <Show when={line()}>
                          {(loc) => (
                            <span class="text-muted-foreground shrink-0 font-mono text-[11px]">
                              {loc()}
                            </span>
                          )}
                        </Show>
                      </span>
                      <span class="text-muted-foreground flex items-center gap-1.5 text-[11px]">
                        <span>{thread.authorName}</span>
                        <Show when={thread.createdByAgent}>
                          <span class="bg-muted text-foreground inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[10px] font-medium">
                            <Bot class="size-2.5" aria-hidden="true" />
                            Agent
                          </span>
                        </Show>
                        <span>· {formatTimestamp(thread.createdAt)}</span>
                      </span>
                    </Button>
                    <span
                      class={[
                        "shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium capitalize",
                        thread.status === "open"
                          ? "bg-info/15 text-info"
                          : thread.status === "accepted" ||
                              thread.status === "resolved"
                            ? "bg-success/15 text-success"
                            : "bg-muted text-muted-foreground",
                      ]}
                    >
                      {thread.status}
                    </span>
                  </div>

                  <Show
                    when={thread.kind === "suggestion" && thread.quote !== null}
                  >
                    <div class="border-border flex flex-col gap-1 overflow-hidden rounded border font-mono text-[11px]">
                      <div class="bg-destructive/10 text-destructive px-2 py-1 whitespace-pre-wrap line-through">
                        {thread.quote}
                      </div>
                      <div class="bg-success/10 text-success px-2 py-1 whitespace-pre-wrap">
                        {thread.suggestedText || "(delete)"}
                      </div>
                    </div>
                  </Show>

                  <Show when={thread.kind === "comment" && thread.quote}>
                    {(quote) => (
                      <blockquote class="border-border text-muted-foreground max-h-20 overflow-auto border-l-2 pl-2 font-mono text-[11px] whitespace-pre-wrap">
                        {quote()}
                      </blockquote>
                    )}
                  </Show>

                  <Show when={thread.comments.length > 0}>
                    <div class="flex flex-col gap-1.5">
                      <For each={thread.comments}>
                        {(comment) => (
                          <div class="bg-chrome-panel/70 flex flex-col gap-0.5 rounded px-2 py-1.5">
                            <div class="text-muted-foreground flex items-center gap-1.5 text-[11px]">
                              <span class="text-foreground font-medium">
                                {comment.authorName}
                              </span>
                              <Show when={comment.createdByAgent}>
                                <span class="bg-muted inline-flex items-center gap-0.5 rounded px-1 text-[10px]">
                                  <Bot class="size-2.5" aria-hidden="true" />
                                  Agent
                                </span>
                              </Show>
                              <span>
                                · {formatTimestamp(comment.createdAt)}
                              </span>
                            </div>
                            {/* renderMarkdown sanitizes HTML before insertion. */}
                            <div
                              class={[
                                markdown.markdown,
                                "text-foreground text-xs",
                              ]}
                              innerHTML={renderMarkdown(comment.body)}
                            />
                          </div>
                        )}
                      </For>
                    </div>
                  </Show>

                  <Show
                    when={thread.resolvedByName && thread.status !== "open"}
                  >
                    <p class="text-muted-foreground text-[11px]">
                      {thread.status === "accepted"
                        ? "Accepted"
                        : thread.status === "rejected"
                          ? "Rejected"
                          : "Resolved"}{" "}
                      by {thread.resolvedByName}
                    </p>
                  </Show>

                  <div class="flex flex-wrap items-center gap-1">
                    <Show
                      when={
                        thread.kind === "suggestion" && thread.status === "open"
                      }
                    >
                      <Show when={project.state.canWrite}>
                        <Button
                          size="sm"
                          variant="default"
                          disabled={isBusy()}
                          onClick={() => void handleAccept(thread)}
                        >
                          <Check class="size-3" aria-hidden="true" />
                          Accept
                        </Button>
                      </Show>
                      <Show when={project.state.canWrite || isAuthor()}>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={isBusy()}
                          onClick={() => void handleReject(thread)}
                        >
                          <X class="size-3" aria-hidden="true" />
                          Reject
                        </Button>
                      </Show>
                    </Show>
                    <Show
                      when={
                        thread.kind === "comment" && project.state.canReview
                      }
                    >
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={isBusy()}
                        onClick={() => void toggleResolve(thread)}
                      >
                        <Show
                          when={thread.status === "open"}
                          fallback={
                            <>
                              <RotateCcw class="size-3" aria-hidden="true" />
                              Reopen
                            </>
                          }
                        >
                          <CheckCheck class="size-3" aria-hidden="true" />
                          Resolve
                        </Show>
                      </Button>
                    </Show>
                    <Show when={project.state.canWrite || isAuthor()}>
                      <Button
                        size="sm"
                        variant="ghost"
                        class="ms-auto"
                        aria-label={`Delete thread in ${locationLabel()}`}
                        data-agent-confirm="Deletes this review thread and all of its comments."
                        disabled={isBusy()}
                        onClick={() => void handleDelete(thread)}
                      >
                        <Trash2 class="size-3" aria-hidden="true" />
                      </Button>
                    </Show>
                  </div>

                  <Show when={project.state.canReview}>
                    <form
                      class="flex flex-col gap-1.5"
                      onSubmit={(event) => void submitReply(thread.id, event)}
                    >
                      <Loading
                        fallback={
                          <Input
                            aria-label={`Reply to ${locationLabel()}`}
                            placeholder="Reply…"
                            value={replyBodies()[thread.id] ?? ""}
                            onValueChange={(value) =>
                              setReplyBodies((prev) => ({
                                ...prev,
                                [thread.id]: value,
                              }))
                            }
                          />
                        }
                      >
                        <CommentEditor
                          compact
                          value={replyBodies()[thread.id] ?? ""}
                          ariaLabel={`Reply to ${locationLabel()}`}
                          placeholder="Reply…"
                          disabled={isBusy()}
                          onInput={(next) =>
                            setReplyBodies((prev) => ({
                              ...prev,
                              [thread.id]: next,
                            }))
                          }
                          onSubmit={() => void submitReply(thread.id)}
                        />
                      </Loading>
                      <div class="flex justify-end">
                        <Button
                          type="submit"
                          size="sm"
                          variant="outline"
                          disabled={
                            isBusy() || !(replyBodies()[thread.id] ?? "").trim()
                          }
                        >
                          Reply
                        </Button>
                      </div>
                    </form>
                  </Show>
                </li>
              );
            }}
          </For>
        </ul>
      </Show>
    </div>
  );
}
