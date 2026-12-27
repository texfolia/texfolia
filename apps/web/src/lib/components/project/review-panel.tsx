import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, RotateCcw, Trash2, X } from "lucide-react";
import { type FormEvent, useState } from "react";

import { Badge } from "#lib/components/ui/badge.tsx";
import { Button } from "#lib/components/ui/button.tsx";
import { ConfirmDialog } from "#lib/components/ui/confirm-dialog.tsx";
import * as Empty from "#lib/components/ui/empty.tsx";
import * as Field from "#lib/components/ui/field.tsx";
import { Input } from "#lib/components/ui/input.tsx";
import * as ScrollArea from "#lib/components/ui/scroll-area.tsx";
import * as SegmentedControl from "#lib/components/ui/segmented-control.tsx";
import { Textarea } from "#lib/components/ui/textarea.tsx";
import * as Toggle from "#lib/components/ui/toggle.tsx";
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

import styles from "./project-panels.module.css";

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
    <div className={styles.panel}>
      <div className="flex items-center justify-between gap-2 border-b px-3 py-2">
        <SegmentedControl.Root
          aria-label="Filter status"
          value={filter}
          onValueChange={(next) => {
            if (typeof next === "string") setFilter(next);
          }}
        >
          <SegmentedControl.Item value="open">
            Open ({openCount})
          </SegmentedControl.Item>
          <SegmentedControl.Item value="closed">Closed</SegmentedControl.Item>
          <SegmentedControl.Item value="all">All</SegmentedControl.Item>
        </SegmentedControl.Root>
        {activeFile && (
          <Toggle.Root
            variant="outline"
            size="sm"
            pressed={thisFileOnly}
            onPressedChange={setThisFileOnly}
            aria-label="Filter to current file"
          >
            This file
          </Toggle.Root>
        )}
      </div>

      <ScrollArea.Root className={styles.panelScroll}>
        <ScrollArea.Viewport>
          <ScrollArea.Content>
            <div className="flex flex-col gap-2 p-1">
              {draft && <ReviewDraft draft={draft} change={change} />}
              {shown.map((thread) => (
                <ReviewItem key={thread.id} thread={thread} change={change} />
              ))}
              {shown.length === 0 && (
                <Empty.Root>
                  <Empty.Header>
                    <Empty.Title>No review items</Empty.Title>
                    <Empty.Description>
                      Select text in the editor to leave a comment or propose a
                      LaTeX suggestion.
                    </Empty.Description>
                  </Empty.Header>
                </Empty.Root>
              )}
            </div>
          </ScrollArea.Content>
        </ScrollArea.Viewport>
        <ScrollArea.Scrollbar orientation="vertical" />
      </ScrollArea.Root>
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
        <Badge variant="info" size="sm">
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
        <Field.Root>
          <Field.Label>Replacement</Field.Label>
          <Textarea
            name="replacement"
            size="sm"
            rows={2}
            placeholder="Proposed LaTeX replacement…"
          />
        </Field.Root>
      )}
      <Field.Root>
        <Field.Label>Note</Field.Label>
        <Textarea
          name="body"
          size="sm"
          rows={2}
          required={!isSuggestion}
          placeholder="Write a comment…"
        />
      </Field.Root>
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
          className={`${styles.rowButton} w-auto p-0`}
          disabled={!path}
          onClick={() => path && workspace.revealSource(path, line)}
        >
          <span className="font-semibold">{thread.authorName}</span>
          <Badge variant="secondary" size="sm">
            {path ?? "Deleted file"}:{line}
          </Badge>
        </button>
        <Badge variant={statusVariants[status]} size="sm">
          {status}
        </Badge>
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
          <Input
            name="body"
            size="sm"
            placeholder="Reply…"
            aria-label="Reply to thread"
          />
          <Button type="submit" size="sm" variant="outline">
            Reply
          </Button>
        </form>
      )}
    </article>
  );
}
