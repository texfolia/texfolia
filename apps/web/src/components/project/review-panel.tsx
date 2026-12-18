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
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/solid/segmented-control";
import { Textarea } from "@ui-sdk/solid/textarea";
import { Toggle } from "@ui-sdk/solid/toggle";
import { createMemo, createSignal, For, lazy, Loading, Show } from "solid-js";

import { Button } from "~/components/ui/button";
import { Skeleton } from "~/components/ui/skeleton";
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
import { useProject, type ReviewDraft } from "~/providers/project-provider";

import markdown from "~/components/ui/markdown.module.css";

const CommentEditor = lazy(() => import("./comment-editor"));

type StatusFilter = "open" | "closed" | "all";

const timestamp = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});
function lineLabel(thread: ProjectCommentThreadItem) {
  if (!thread.startLine) return null;
  if (!thread.endLine || thread.endLine === thread.startLine)
    return `L${thread.startLine}`;
  return `L${thread.startLine}–${thread.endLine}`;
}

function Byline(props: {
  author: Pick<
    ProjectCommentThreadItem,
    "authorName" | "createdByAgent" | "createdAt"
  >;
}) {
  return (
    <span class="text-muted-foreground flex items-center gap-1.5 text-[11px]">
      <span>{props.author.authorName}</span>
      <Show when={props.author.createdByAgent}>
        <span class="bg-muted text-foreground inline-flex items-center gap-0.5 rounded px-1 text-[10px] font-medium">
          <Bot class="size-2.5" aria-hidden="true" />
          Agent
        </span>
      </Show>
      <span>· {timestamp.format(props.author.createdAt)}</span>
    </span>
  );
}

function ReviewEditor(props: Parameters<typeof CommentEditor>[0]) {
  return (
    <Loading
      fallback={
        <Textarea
          rows={props.compact ? 1 : 2}
          aria-label={props.ariaLabel}
          placeholder={props.placeholder}
          class={[
            "bg-chrome-panel min-h-0 resize-none px-2 py-1.5 text-xs",
            props.compact ? "h-[3.8125rem]" : "h-[5.5625rem]",
          ]}
          disabled={props.disabled}
          value={props.value}
          onValueChange={props.onInput}
        />
      }
    >
      <CommentEditor {...props} />
    </Loading>
  );
}

function useReviewActions() {
  const project = useProject();
  const [busy, setBusy] = createSignal(new Set<string>());
  const [error, setError] = createSignal("");
  async function run<T>(id: string, action: string, save: () => Promise<T>) {
    if (busy().has(id)) return;
    setBusy((prev) => new Set(prev).add(id));
    setError("");
    try {
      const result = await save();
      await project.refreshReviewThreads();
      return result;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : `Could not ${action}.`);
    } finally {
      setBusy((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  }
  return { busy, error, run };
}
type ReviewActions = ReturnType<typeof useReviewActions>;

function sameDraft(current: ReviewDraft | null | undefined, next: ReviewDraft) {
  return (
    current?.nodeId === next.nodeId &&
    current.kind === next.kind &&
    current.anchor?.fromOffset === next.anchor?.fromOffset &&
    current.anchor?.toOffset === next.anchor?.toOffset &&
    current.anchor?.quote === next.anchor?.quote
  );
}

function DraftForm(props: { draft: ReviewDraft; actions: ReviewActions }) {
  const project = useProject();
  const draft = props.draft;
  const suggestion = draft.kind === "suggestion";
  const [body, setBody] = createSignal("");
  const [replacement, setReplacement] = createSignal(draft.anchor?.quote ?? "");
  const busy = () => props.actions.busy().has("draft");
  async function submit() {
    const input = {
      projectId: project.id,
      nodeId: draft.nodeId,
      ...draft.anchor,
    };
    const text = body().trim();
    const createdId = await props.actions.run(
      "draft",
      "save review item",
      async () => {
        if (!suggestion && !text) throw new Error("Comment cannot be empty.");
        const created = suggestion
          ? await createProjectSuggestion({
              ...input,
              body: text || undefined,
              quote: draft.anchor?.quote ?? "",
              suggestedText: replacement(),
            })
          : await createProjectCommentThread({ ...input, body: text });
        if (sameDraft(project.reviewDraft(), draft)) project.clearReviewDraft();
        return created.id;
      },
    );
    if (createdId) project.selectReviewThread(createdId);
  }
  return (
    <form
      class="border-border bg-background flex flex-col gap-2 rounded-md border p-2.5"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <div class="flex items-center justify-between gap-2 text-xs">
        <span class="flex items-center gap-1.5 font-medium">
          <Show
            when={suggestion}
            fallback={<MessageSquare class="size-3.5" aria-hidden="true" />}
          >
            <FilePenLine class="size-3.5" aria-hidden="true" />
          </Show>
          {suggestion ? "New suggestion" : "New comment"}
        </span>
        <span class="text-muted-foreground truncate">
          {draft.path}
          {draft.anchor && `:${draft.anchor.startLine}`}
        </span>
      </div>
      <Show when={draft.anchor?.quote}>
        <pre class="bg-muted/50 max-h-24 overflow-auto rounded px-2 py-1 font-mono text-xs whitespace-pre-wrap">
          {draft.anchor?.quote}
        </pre>
      </Show>
      <Show when={suggestion}>
        <Field name="suggestedText" class="flex flex-col gap-1 text-xs">
          <FieldLabel class="text-muted-foreground">
            Suggested replacement
          </FieldLabel>
          <Textarea
            rows={3}
            autoResize
            class="bg-chrome-panel px-2 py-1.5 font-mono text-xs"
            disabled={busy()}
            value={replacement()}
            onValueChange={setReplacement}
          />
        </Field>
      </Show>
      <ReviewEditor
        value={body()}
        ariaLabel={suggestion ? "Suggestion explanation" : "Review comment"}
        placeholder={
          suggestion ? "Explain why (optional)…" : "Write a review comment…"
        }
        disabled={busy()}
        onInput={setBody}
        onSubmit={submit}
      />
      <div class="flex justify-end gap-1.5">
        <Button
          size="sm"
          variant="ghost"
          disabled={busy()}
          onClick={() => project.clearReviewDraft()}
        >
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={busy()}>
          {suggestion ? "Submit suggestion" : "Post comment"}
        </Button>
      </div>
    </form>
  );
}

function ReviewThread(props: {
  thread: ProjectCommentThreadItem;
  actions: ReviewActions;
  reply: string;
  onReply: (body: string) => void;
}) {
  const project = useProject();
  const thread = props.thread;
  const target = { projectId: project.id, threadId: thread.id };
  const open = thread.status === "open";
  const canManage = () =>
    project.state.canWrite || thread.authorId === project.userId;
  const isBusy = () => props.actions.busy().has(thread.id);
  const isSelected = () => project.selectedReviewThreadId() === thread.id;
  const line = lineLabel(thread);
  const locationLabel = [thread.path ?? "Deleted file", line]
    .filter(Boolean)
    .join(" ");
  const run = (action: string, save: () => Promise<unknown>) =>
    props.actions.run(thread.id, action, save);
  async function apply() {
    await project.saveSources();
    await acceptProjectSuggestion(target);
    await project.refreshFiles();
    project.setStatus("Suggestion applied.");
  }
  function reply() {
    const body = props.reply.trim();
    if (!body) return;
    void run("post reply", async () => {
      await replyProjectCommentThread({ ...target, body });
      props.onReply("");
    });
  }
  function jump() {
    project.selectReviewThread(thread.id);
    if (thread.path) project.revealSource(thread.path, thread.startLine ?? 1);
  }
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
          aria-label={`Jump to ${locationLabel}`}
          class="h-auto min-w-0 flex-1 flex-col items-start gap-0.5 p-0 text-left hover:bg-transparent hover:underline"
          onClick={jump}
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
            <span class="truncate">{thread.path ?? "Deleted file"}</span>
            <Show when={line}>
              {(loc) => (
                <span class="text-muted-foreground shrink-0 font-mono text-[11px]">
                  {loc()}
                </span>
              )}
            </Show>
          </span>
          <Byline author={thread} />
        </Button>
        <span
          class={[
            "shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium capitalize",
            thread.status === "open"
              ? "bg-info/15 text-info"
              : thread.status === "accepted" || thread.status === "resolved"
                ? "bg-success/15 text-success"
                : "bg-muted text-muted-foreground",
          ]}
        >
          {thread.status}
        </span>
      </div>

      <Show when={thread.kind === "suggestion" && thread.quote !== null}>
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
                <Byline author={comment} />
                {/* renderMarkdown sanitizes HTML before insertion. */}
                <div
                  class={[markdown.markdown, "text-foreground text-xs"]}
                  innerHTML={renderMarkdown(comment.body)}
                />
              </div>
            )}
          </For>
        </div>
      </Show>

      <Show when={thread.resolvedByName && thread.status !== "open"}>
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
        <Show when={thread.kind === "suggestion" && open}>
          <Show when={project.state.canWrite}>
            <Button
              size="sm"
              disabled={isBusy()}
              onClick={() => run("apply suggestion", apply)}
            >
              <Check class="size-3" aria-hidden="true" />
              Accept
            </Button>
          </Show>
          <Show when={canManage()}>
            <Button
              size="sm"
              variant="outline"
              disabled={isBusy()}
              onClick={() =>
                run("reject suggestion", () => rejectProjectSuggestion(target))
              }
            >
              <X class="size-3" aria-hidden="true" />
              Reject
            </Button>
          </Show>
        </Show>
        <Show when={thread.kind === "comment" && project.state.canReview}>
          <Button
            size="sm"
            variant="outline"
            disabled={isBusy()}
            onClick={() =>
              run("update comment thread", () =>
                resolveProjectCommentThread({ ...target, resolved: open }),
              )
            }
          >
            <Show
              when={open}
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
        <Show when={canManage()}>
          <Button
            size="sm"
            variant="ghost"
            class="ms-auto"
            aria-label={`Delete thread in ${locationLabel}`}
            data-agent-confirm="Deletes this review thread and all of its comments."
            disabled={isBusy()}
            onClick={() =>
              run("delete thread", () => removeProjectCommentThread(target))
            }
          >
            <Trash2 class="size-3" aria-hidden="true" />
          </Button>
        </Show>
      </div>
      <Show when={project.state.canReview}>
        <form
          class="flex flex-col gap-1.5"
          onSubmit={(event) => {
            event.preventDefault();
            reply();
          }}
        >
          <ReviewEditor
            compact
            value={props.reply}
            ariaLabel={`Reply to ${locationLabel}`}
            placeholder="Reply…"
            disabled={isBusy()}
            onInput={props.onReply}
            onSubmit={reply}
          />
          <div class="flex justify-end">
            <Button
              type="submit"
              size="sm"
              variant="outline"
              disabled={isBusy() || !props.reply.trim()}
            >
              Reply
            </Button>
          </div>
        </form>
      </Show>
    </li>
  );
}

export function ReviewPanel() {
  const project = useProject();
  const actions = useReviewActions();
  const draft = createMemo<ReviewDraft | null>((previous) => {
    const next = project.reviewDraft();
    return previous && next && sameDraft(previous, next) ? previous : next;
  });
  const [statusFilter, setStatusFilter] = createSignal<StatusFilter>("open");
  const [thisFile, setThisFile] = createSignal(false);
  const [replies, setReplies] = createSignal<Record<string, string>>({});
  const activeFile = createMemo(() => {
    const id = project.activePanelId();
    if (!id) return undefined;
    const file = project.filesById().get(id);
    return file?.kind === "text" ? file : undefined;
  });

  const filteredThreads = createMemo(() => {
    const filter = statusFilter();
    const currentFileId = activeFile()?.id;
    return project.reviewThreads().filter((thread) => {
      if (thisFile() && currentFileId && thread.nodeId !== currentFileId)
        return false;
      if (filter === "open") return thread.status === "open";
      if (filter === "closed") return thread.status !== "open";
      return true;
    });
  });

  const openCount = createMemo(
    () => project.reviewThreads().filter((t) => t.status === "open").length,
  );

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
              pressed={thisFile()}
              onPressedChange={setThisFile}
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

      <Show when={actions.error()}>
        {(message) => (
          <p
            role="alert"
            class="border-destructive/40 bg-destructive/10 text-destructive rounded border px-2.5 py-1.5 text-xs"
          >
            {message()}
          </p>
        )}
      </Show>

      <Show when={draft()} keyed>
        {(item) => <DraftForm draft={item} actions={actions} />}
      </Show>
      <Show
        when={filteredThreads().length > 0}
        fallback={
          <Show
            when={project.reviewLoading()}
            fallback={
              <p class="text-muted-foreground py-4 text-center text-xs">
                No comments or suggestions here yet.
              </p>
            }
          >
            <div
              aria-busy="true"
              class="border-border flex flex-col gap-2 rounded-md border p-2.5"
            >
              <div class="flex h-9 flex-col justify-between">
                <Skeleton class="h-4 w-1/3" />
                <Skeleton class="h-3 w-1/2" />
              </div>
              <Skeleton class="h-12 w-full" />
              <div class="grid h-12 gap-1">
                <Skeleton class="h-3 w-1/2" />
                <Skeleton class="h-4 w-3/4" />
              </div>
              <Skeleton class="h-7 w-20" />
              <Show when={project.state.canReview}>
                <div class="grid gap-1.5">
                  <Skeleton class="h-[3.8125rem] w-full" />
                  <Skeleton class="h-7 w-16 justify-self-end" />
                </div>
              </Show>
            </div>
          </Show>
        }
      >
        <ul class="flex flex-col gap-2" aria-label="Review threads">
          <For each={filteredThreads()}>
            {(thread) => (
              <ReviewThread
                thread={thread}
                actions={actions}
                reply={replies()[thread.id] ?? ""}
                onReply={(body) =>
                  setReplies((prev) => ({ ...prev, [thread.id]: body }))
                }
              />
            )}
          </For>
        </ul>
      </Show>
    </div>
  );
}
