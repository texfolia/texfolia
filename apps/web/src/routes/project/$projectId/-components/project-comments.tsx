import { IconCheck, IconDots, IconRestore } from "@tabler/icons-react";
import { cn } from "cn";
import { type FormEvent, useEffect, useMemo, useState } from "react";

import { type Confirmation, ConfirmDialog } from "#/components/confirm-dialog";
import { MentionText } from "#/components/mention-chip";
import { MentionComposer } from "#/components/mention-composer";
import { Button } from "#/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "#/components/ui/dropdown-menu";
import type { CommentThread } from "#/hooks/use-comments";
import { resolveCommentAnchor } from "#/lib/comments/anchor";
import {
  createCommentThread,
  deleteComment,
  deleteCommentThread,
  replyToCommentThread,
  resolveCommentThread,
  updateComment,
} from "#/lib/comments/project-comments.functions";
import { maxCommentLength } from "#/lib/comments/project-comments.schema";
import type { MentionCandidate, ResolvedMention } from "#/lib/mentions/tokens";
import {
  useWorkspace,
  useWorkspaceActions,
} from "#/providers/workspace-provider";

type Filter = "open" | "resolved";
type Located = CommentThread & {
  path: string;
  range: { from: number; to: number } | null;
  line: number | null;
};

const dateFormat = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

function failureMessage(failure: unknown) {
  return failure instanceof Error
    ? failure.message
    : "Comments could not be updated. Try again.";
}

export function ProjectComments() {
  const { holdDocument } = useWorkspaceActions();
  const { comments, collaboration, paths } = useWorkspace(
    ({ comments, collaboration, paths }) => ({
      comments,
      collaboration,
      paths,
    }),
  );
  const [filter, setFilter] = useState<Filter>("open");
  const threads = comments.data?.threads;
  // Positions resolve against the live documents of commented files.
  const commented = [...new Set((threads ?? []).map((thread) => thread.nodeId))]
    .sort()
    .join(" ");
  useEffect(() => {
    const releases = commented ? commented.split(" ").map(holdDocument) : [];
    return () => releases.forEach((release) => release());
  }, [commented, holdDocument]);
  const located = useMemo<Located[]>(() => {
    const texts = new Map<string, string>();
    return (threads ?? [])
      .map((thread) => {
        const text = collaboration.get(thread.nodeId)?.text;
        const range = text ? resolveCommentAnchor(text, thread) : null;
        let line: number | null = null;
        if (text && range) {
          let value = texts.get(thread.nodeId);
          if (value === undefined) {
            value = text.toString();
            texts.set(thread.nodeId, value);
          }
          line = value.slice(0, range.from).split("\n").length;
        }
        return {
          ...thread,
          path: paths.get(thread.nodeId) ?? "Unknown file",
          range,
          line,
        };
      })
      .sort(
        (a, b) =>
          a.path.localeCompare(b.path) ||
          (a.range?.from ?? Infinity) - (b.range?.from ?? Infinity) ||
          a.createdAt.getTime() - b.createdAt.getTime(),
      );
    // Positions are read when the thread list or open files change.
  }, [threads, collaboration, paths]);

  const activeId = comments.activeId;
  const focusSequence = comments.focusSequence;
  useEffect(() => {
    if (!activeId || !focusSequence) return;
    const target = threads?.find((thread) => thread.id === activeId);
    setFilter(target?.resolvedAt ? "resolved" : "open");
    requestAnimationFrame(() => {
      const element = document.getElementById(`comment-thread-${activeId}`);
      element?.scrollIntoView({ block: "nearest" });
      element?.focus({ preventScroll: true });
    });
  }, [activeId, focusSequence, threads]);

  const open = located.filter((thread) => !thread.resolvedAt);
  const resolved = located.filter((thread) => thread.resolvedAt);
  const shown = filter === "open" ? open : resolved;
  return (
    <div className="flex min-h-0 flex-1 flex-col text-xs">
      <div
        role="toolbar"
        aria-label="Comment filter"
        className="flex shrink-0 gap-1 border-b p-1"
      >
        {(
          [
            ["open", `Open (${open.length})`],
            ["resolved", `Resolved (${resolved.length})`],
          ] satisfies [Filter, string][]
        ).map(([value, label]) => (
          <Button
            key={value}
            size="xs"
            variant="ghost"
            aria-pressed={filter === value}
            className="aria-pressed:bg-muted flex-1"
            onClick={() => setFilter(value)}
          >
            {label}
          </Button>
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        {comments.draft && <DraftComposer />}
        {comments.error && (
          <p role="alert" className="text-destructive p-2">
            {comments.error}
          </p>
        )}
        {!comments.data && !comments.error && (
          <p role="status" className="text-muted-foreground p-2">
            Loading comments…
          </p>
        )}
        {comments.data && !shown.length && !comments.draft && (
          <p className="text-muted-foreground p-3">
            {filter !== "open"
              ? "No resolved comments."
              : comments.data.canComment
                ? "No open comments. Select text in a file, then choose Add comment from the editor toolbar or context menu."
                : "No open comments. You can view this project but not comment on it."}
          </p>
        )}
        <ul className="divide-y">
          {shown.map((thread) => (
            <li key={thread.id}>
              <ThreadCard thread={thread} />
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function DraftComposer() {
  const { projectId } = useWorkspaceActions();
  const { comments, paths, mentionCandidates } = useWorkspace(
    ({ comments, paths, mentionCandidates }) => ({
      comments,
      paths,
      mentionCandidates,
    }),
  );
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const draft = comments.draft;
  // A new selection starts a new draft.
  useEffect(() => {
    setBody("");
    setError("");
  }, [draft]);
  if (!draft) return null;
  const { cancelDraft, run, selectThread } = comments;
  async function submit(event?: FormEvent) {
    event?.preventDefault();
    if (!draft || busy || !body.trim()) return;
    setBusy(true);
    setError("");
    try {
      const { threadId } = await run(() =>
        createCommentThread({
          data: { projectId, ...draft, body },
        }),
      );
      cancelDraft();
      selectThread(threadId);
    } catch (failure) {
      setError(failureMessage(failure));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form
      aria-label="New comment"
      className="bg-muted/40 flex flex-col gap-2 border-b p-2"
      onSubmit={(event) => void submit(event)}
    >
      <p className="text-muted-foreground truncate">
        {paths.get(draft.nodeId)}
      </p>
      <Quote text={draft.quote} />
      <MentionComposer
        autoFocus
        ariaLabel="Comment"
        placeholder="Add a comment… Type @ to mention someone."
        maxLength={maxCommentLength}
        value={body}
        candidates={mentionCandidates}
        disabled={busy}
        className="min-h-16"
        onValueChange={setBody}
        onSubmit={() => void submit()}
        onCancel={cancelDraft}
      />
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-1">
        <Button
          type="button"
          size="xs"
          variant="ghost"
          disabled={busy}
          onClick={cancelDraft}
        >
          Cancel
        </Button>
        <Button type="submit" size="xs" disabled={busy || !body.trim()}>
          {busy ? "Commenting…" : "Comment"}
        </Button>
      </div>
    </form>
  );
}

function Quote({ text }: { text: string }) {
  return (
    <blockquote className="text-muted-foreground border-highlight/60 line-clamp-3 border-l-2 pl-2 font-mono whitespace-pre-wrap">
      {text}
    </blockquote>
  );
}

function ThreadCard({ thread }: { thread: Located }) {
  const { projectId, revealRange } = useWorkspaceActions();
  const { comments, mentionCandidates } = useWorkspace(
    ({ comments, mentionCandidates }) => ({ comments, mentionCandidates }),
  );
  const [reply, setReply] = useState("");
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!comments.data) return null;
  const { data, run, selectThread, activeId } = comments;
  const active = activeId === thread.id;
  // Google Docs rules: commenters resolve any thread and manage their own
  // comments; editors also delete anyone's; viewers only read.
  const canDelete =
    data.canModerate || (data.canComment && thread.createdBy === data.userId);
  // The anchored text was deleted when its range collapsed.
  const detached =
    thread.range !== null && thread.range.from === thread.range.to;

  async function act(action: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await run(action, thread.id);
      return true;
    } catch (failure) {
      setError(failureMessage(failure));
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function submitReply(event?: FormEvent) {
    event?.preventDefault();
    if (busy || !reply.trim()) return;
    if (
      await act(() =>
        replyToCommentThread({
          data: { projectId, threadId: thread.id, body: reply },
        }),
      )
    )
      setReply("");
  }
  function show() {
    selectThread(thread.id);
    if (thread.range) revealRange(thread.nodeId, thread.range);
  }

  return (
    <article
      id={`comment-thread-${thread.id}`}
      tabIndex={-1}
      aria-label={`Comment on ${thread.path}`}
      aria-current={active || undefined}
      className={cn(
        "flex flex-col gap-2 p-2 outline-none",
        active && "bg-muted/60 ring-ring/50 ring-2 ring-inset",
      )}
    >
      <div className="flex items-start gap-1">
        <button
          type="button"
          className="hover:bg-muted focus-visible:ring-ring flex min-w-0 flex-1 flex-col gap-1 rounded-md p-1 text-left outline-none focus-visible:ring-2"
          onClick={show}
        >
          <span className="text-muted-foreground block truncate">
            {thread.path}
            {thread.line !== null && `:${thread.line}`}
            {thread.range === null && " · position unavailable"}
            {detached && " · text deleted"}
          </span>
          <Quote text={thread.quote} />
        </button>
        {data.canComment && (
          <Button
            size="icon-xs"
            variant="ghost"
            disabled={busy}
            aria-label={thread.resolvedAt ? "Reopen thread" : "Resolve thread"}
            title={thread.resolvedAt ? "Reopen" : "Resolve"}
            onClick={() =>
              void act(() =>
                resolveCommentThread({
                  data: {
                    projectId,
                    threadId: thread.id,
                    resolved: !thread.resolvedAt,
                  },
                }),
              )
            }
          >
            {thread.resolvedAt ? <IconRestore /> : <IconCheck />}
          </Button>
        )}
        {canDelete && (
          <DropdownMenu>
            <DropdownMenuTrigger
              render={<Button variant="ghost" size="icon-xs" />}
              aria-label="Thread actions"
              title="Thread actions"
              disabled={busy}
            >
              <IconDots />
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem
                variant="destructive"
                onClick={() =>
                  setConfirmation({
                    title: "Delete thread?",
                    description:
                      "This deletes the thread and all of its replies for everyone.",
                    action: "Delete thread",
                    onConfirm: () =>
                      void act(() =>
                        deleteCommentThread({
                          data: { projectId, threadId: thread.id },
                        }),
                      ),
                  })
                }
              >
                Delete thread
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      {thread.resolvedAt && (
        <p className="text-muted-foreground">
          Resolved{thread.resolvedByName && ` by ${thread.resolvedByName}`} ·{" "}
          {dateFormat.format(thread.resolvedAt)}
        </p>
      )}
      <ol className="flex flex-col gap-2">
        {thread.comments.map((comment) => (
          <li key={comment.id}>
            <CommentItem
              comment={comment}
              mentions={data.mentions}
              candidates={mentionCandidates}
              canEdit={data.canComment && comment.authorId === data.userId}
              canDelete={
                data.canModerate ||
                (data.canComment && comment.authorId === data.userId)
              }
              onUpdate={(body) =>
                act(() =>
                  updateComment({
                    data: { projectId, commentId: comment.id, body },
                  }),
                )
              }
              onDelete={() =>
                setConfirmation({
                  title: "Delete comment?",
                  description: "This deletes the comment for everyone.",
                  action: "Delete comment",
                  onConfirm: () =>
                    void act(() =>
                      deleteComment({
                        data: { projectId, commentId: comment.id },
                      }),
                    ),
                })
              }
              busy={busy}
            />
          </li>
        ))}
      </ol>
      {data.canComment && (
        <form
          aria-label="Reply"
          className="flex flex-col gap-1"
          onSubmit={(event) => void submitReply(event)}
        >
          <MentionComposer
            ariaLabel="Reply"
            placeholder={
              thread.resolvedAt
                ? "Reply to reopen… Type @ to mention."
                : "Reply… Type @ to mention."
            }
            maxLength={maxCommentLength}
            value={reply}
            candidates={mentionCandidates}
            disabled={busy}
            className="min-h-8 py-1"
            onFocus={() => selectThread(thread.id)}
            onValueChange={setReply}
            onSubmit={() => void submitReply()}
            onCancel={() => setReply("")}
          />
          {reply.trim() && (
            <div className="flex justify-end gap-1">
              <Button
                type="button"
                size="xs"
                variant="ghost"
                disabled={busy}
                onClick={() => setReply("")}
              >
                Cancel
              </Button>
              <Button type="submit" size="xs" disabled={busy}>
                Reply
              </Button>
            </div>
          )}
        </form>
      )}
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      <ConfirmDialog
        confirmation={confirmation}
        onClose={() => setConfirmation(null)}
      />
    </article>
  );
}

function CommentItem({
  comment,
  mentions,
  candidates,
  canEdit,
  canDelete,
  busy,
  onUpdate,
  onDelete,
}: {
  comment: CommentThread["comments"][number];
  mentions: Readonly<Record<string, ResolvedMention>>;
  candidates: readonly MentionCandidate[];
  canEdit: boolean;
  canDelete: boolean;
  busy: boolean;
  onUpdate: (body: string) => Promise<boolean>;
  onDelete: () => void;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  async function save(event?: FormEvent) {
    event?.preventDefault();
    if (editing === null || !editing.trim()) return;
    if (editing === comment.body || (await onUpdate(editing))) setEditing(null);
  }
  return (
    <div className="flex flex-col gap-0.5">
      <div className="flex items-center gap-1">
        <span className="min-w-0 truncate font-medium">
          {comment.authorName}
        </span>
        <span className="text-muted-foreground shrink-0">
          {dateFormat.format(comment.createdAt)}
          {comment.editedAt && " (edited)"}
        </span>
        {(canEdit || canDelete) && editing === null && (
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button variant="ghost" size="icon-xs" className="ml-auto" />
              }
              aria-label="Comment actions"
              title="Comment actions"
              disabled={busy}
            >
              <IconDots />
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              {canEdit && (
                <DropdownMenuItem onClick={() => setEditing(comment.body)}>
                  Edit
                </DropdownMenuItem>
              )}
              {canDelete && (
                <DropdownMenuItem variant="destructive" onClick={onDelete}>
                  Delete
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      {editing === null ? (
        <p className="wrap-anywhere whitespace-pre-wrap">
          <MentionText text={comment.body} mentions={mentions} />
        </p>
      ) : (
        <form
          aria-label="Edit comment"
          className="flex flex-col gap-1"
          onSubmit={(event) => void save(event)}
        >
          <MentionComposer
            autoFocus
            ariaLabel="Comment"
            maxLength={maxCommentLength}
            value={editing}
            candidates={candidates}
            disabled={busy}
            className="min-h-8 py-1"
            onValueChange={setEditing}
            onSubmit={() => void save()}
            onCancel={() => setEditing(null)}
          />
          <div className="flex justify-end gap-1">
            <Button
              type="button"
              size="xs"
              variant="ghost"
              disabled={busy}
              onClick={() => setEditing(null)}
            >
              Cancel
            </Button>
            <Button type="submit" size="xs" disabled={busy || !editing.trim()}>
              Save
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
