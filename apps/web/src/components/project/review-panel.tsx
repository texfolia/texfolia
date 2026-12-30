import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, RotateCcw, Trash2, X } from "lucide-react";
import { type FormEvent, useState } from "react";

import { ConfirmDialog } from "#components/confirm-dialog.tsx";
import { Badge } from "#components/ui/badge.tsx";
import { Button } from "#components/ui/button.tsx";
import { Empty, EmptyHeader, EmptyTitle } from "#components/ui/empty.tsx";
import { Field, FieldLabel } from "#components/ui/field.tsx";
import { Input } from "#components/ui/input.tsx";
import { ScrollArea } from "#components/ui/scroll-area.tsx";
import {} from "#components/ui/scroll-area.tsx";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "#components/ui/segmented-control.tsx";
import { Textarea } from "#components/ui/textarea.tsx";
import { Toggle } from "#components/ui/toggle.tsx";
import { saveProject } from "#lib/projects/build.ts";
import {
  useActiveFile,
  useProject,
  useWorkspace,
  useWorkspaceState,
} from "#lib/projects/workspace-context.ts";
import type {
  DraftReview,
  ProjectWorkspaceState,
} from "#lib/projects/workspace-state.ts";
import { requestErrorMessage } from "#lib/request-error.ts";
import {
  type ProjectReviews,
  projectReviewsQuery,
  updateReview,
} from "#lib/review/reviews.functions.ts";

type ReviewThread = ProjectReviews[number];
type ReviewChange = (
  operation: ReviewOperation,
  done?: string,
) => Promise<boolean>;
type ReviewOperation = Parameters<typeof updateReview>[0]["data"];

const cardClass = "bg-card flex flex-col gap-2 rounded-xl border p-3";
const quoteClass = "bg-muted overflow-x-auto rounded-md px-2 py-1.5 text-xs";

const statusVariants = {
  open: "info",
  accepted: "success",
  resolved: "success",
  rejected: "secondary",
} as const;

/** Changes a review, and says in the status bar when that fails. */
function useReviewChange(workspace: ProjectWorkspaceState): ReviewChange {
  const queryClient = useQueryClient();
  return async (operation, done = "") => {
    try {
      await updateReview({ data: operation });
      await queryClient.invalidateQueries(
        projectReviewsQuery(workspace.projectId),
      );
      workspace.update({ statusText: done });
      return true;
    } catch (cause) {
      workspace.update({
        statusText: requestErrorMessage(cause, "Could not update the review"),
      });
      return false;
    }
  };
}

export function ReviewPanel() {
  const workspace = useWorkspace();
  const { data: threads = [] } = useQuery(
    projectReviewsQuery(workspace.projectId),
  );
  const draft = useWorkspaceState((state) => state.draftReview);
  const activeFile = useActiveFile();
  const change = useReviewChange(workspace);
  const [filter, setFilter] = useState("open");
  const [thisFileOnly, setThisFileOnly] = useState(false);

  const openCount = threads.filter(({ status }) => status === "open").length;
  const shown = threads.filter(
    ({ status, nodeId }) =>
      (filter === "all" || (filter === "open") === (status === "open")) &&
      (!thisFileOnly || !activeFile || nodeId === activeFile.id),
  );

  return (
    <div className="bg-background flex h-full min-h-0 flex-col">
      <div className="flex items-center justify-between gap-2 border-b px-3 py-2">
        <SegmentedControl
          aria-label="Filter status"
          value={filter}
          onValueChange={(next) => {
            if (typeof next === "string") setFilter(next);
          }}
        >
          <SegmentedControlItem value="open">
            Open ({openCount})
          </SegmentedControlItem>
          <SegmentedControlItem value="closed">Closed</SegmentedControlItem>
          <SegmentedControlItem value="all">All</SegmentedControlItem>
        </SegmentedControl>
        {activeFile && (
          <Toggle
            variant="outline"
            size="sm"
            pressed={thisFileOnly}
            onPressedChange={setThisFileOnly}
            aria-label="Filter to current file"
          >
            This file
          </Toggle>
        )}
      </div>

      <ScrollArea className="min-h-0 flex-1 overflow-auto p-2">
        <div className="flex flex-col gap-2 p-1">
          {draft && <ReviewDraft draft={draft} change={change} />}
          {shown.map((thread) => (
            <ReviewItem key={thread.id} thread={thread} change={change} />
          ))}
          {shown.length === 0 && (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>
                  <h3>No review items</h3>
                </EmptyTitle>
              </EmptyHeader>
            </Empty>
          )}
        </div>
      </ScrollArea>
    </div>
  );
}

function ReviewDraft({
  draft,
  change,
}: {
  draft: DraftReview;
  change: ReviewChange;
}) {
  const workspace = useWorkspace();
  const { kind, ...anchor } = draft;
  const isSuggestion = kind === "suggestion";
  const cancel = () => workspace.update({ draftReview: null });

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const body = String(form.get("body")).trim();
    if (!isSuggestion && !body) return;
    if (!(await saveProject(workspace))) return;
    const { projectId } = workspace;
    const saved = await change(
      isSuggestion
        ? {
            ...anchor,
            projectId,
            action: "suggest",
            body: body || "Suggested edit",
            suggestedText: String(form.get("replacement")),
          }
        : { ...anchor, projectId, action: "comment", body },
    );
    if (saved) cancel();
  }

  return (
    <form onSubmit={submit} className={cardClass}>
      <div className="flex items-center justify-between">
        <Badge variant="info">
          {isSuggestion ? "New suggestion" : "New comment"}
        </Badge>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label="Cancel draft"
          onClick={cancel}
        >
          <X aria-hidden="true" />
        </Button>
      </div>
      {draft.quote && <pre className={quoteClass}>{draft.quote}</pre>}
      {isSuggestion && (
        <Field>
          <FieldLabel>Replacement</FieldLabel>
          <Textarea name="replacement" rows={2} placeholder="Replacement" />
        </Field>
      )}
      <Field>
        <FieldLabel>Note</FieldLabel>
        <Textarea
          name="body"
          rows={2}
          required={!isSuggestion}
          placeholder="Comment"
        />
      </Field>
      <div className="flex justify-end gap-1.5">
        <Button type="button" variant="outline" size="xs" onClick={cancel}>
          Cancel
        </Button>
        <Button type="submit" size="xs">
          Post
        </Button>
      </div>
    </form>
  );
}

function ReviewItem({
  thread,
  change,
}: {
  thread: ReviewThread;
  change: ReviewChange;
}) {
  const workspace = useWorkspace();
  const { projectId } = workspace;
  const { id: threadId, status, kind, quote } = thread;
  const canWrite = useProject((project) => project.canWrite);
  const path = useProject(
    ({ nodes }) => nodes.find(({ id }) => id === thread.nodeId)?.path,
  );
  const [isDeleting, setIsDeleting] = useState(false);
  const line = thread.startLine ?? 1;
  const [comment, ...replies] = thread.comments;
  const decide = (action: "resolve" | "reject" | "reopen" | "delete") =>
    void change({ projectId, threadId, action });

  async function accept() {
    // The server applies the suggestion to the live text.
    if (await saveProject(workspace))
      await change(
        { projectId, threadId, action: "accept" },
        "Suggestion applied",
      );
  }

  return (
    <article className={cardClass}>
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          className="hover:bg-accent flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-start text-xs"
          disabled={!path}
          onClick={() => path && workspace.revealSource(path, line)}
        >
          <span className="font-semibold">{thread.authorName}</span>
          <Badge variant="secondary">
            {path ?? "Deleted file"}:{line}
          </Badge>
        </button>
        <Badge variant={statusVariants[status]}>{status}</Badge>
      </div>

      {quote && <pre className={quoteClass}>{quote}</pre>}
      <p className="text-[0.8125rem] leading-normal whitespace-pre-wrap">
        {comment?.body}
      </p>
      {replies.length > 0 && (
        <div className="flex flex-col gap-1.5 border-t pt-2">
          {replies.map(({ id, authorName, body }) => (
            <div key={id} className="text-xs">
              <strong>{authorName}</strong>: {body}
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-1.5">
        {status !== "open" ? (
          <Button size="xs" variant="outline" onClick={() => decide("reopen")}>
            <RotateCcw aria-hidden="true" />
            <span>Reopen</span>
          </Button>
        ) : kind === "suggestion" && canWrite ? (
          <>
            <Button size="xs" onClick={() => void accept()}>
              <Check aria-hidden="true" />
              <span>Accept</span>
            </Button>
            <Button
              size="xs"
              variant="outline"
              onClick={() => decide("reject")}
            >
              <X aria-hidden="true" />
              <span>Reject</span>
            </Button>
          </>
        ) : (
          <Button size="xs" variant="outline" onClick={() => decide("resolve")}>
            <Check aria-hidden="true" />
            <span>Resolve</span>
          </Button>
        )}
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label="Delete thread"
          onClick={() => setIsDeleting(true)}
        >
          <Trash2 aria-hidden="true" />
        </Button>
      </div>
      <ConfirmDialog
        open={isDeleting}
        onOpenChange={setIsDeleting}
        title={`Delete this ${kind} by ${thread.authorName}?`}
        description={`The ${kind} and its replies are lost for everyone.`}
        action="Delete thread"
        onConfirm={() => decide("delete")}
      />

      {status === "open" && (
        <form
          className="flex gap-1.5"
          onSubmit={async (event) => {
            event.preventDefault();
            const form = event.currentTarget;
            const body = String(new FormData(form).get("body")).trim();
            if (
              body &&
              (await change({ projectId, threadId, action: "reply", body }))
            )
              form.reset();
          }}
        >
          <Input name="body" placeholder="Reply" aria-label="Reply to thread" />
          <Button type="submit" variant="outline">
            Reply
          </Button>
        </form>
      )}
    </article>
  );
}
