import { MessageSquarePlus } from "@lucide/solid";
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/solid/segmented-control";
import { Toggle } from "@ui-sdk/solid/toggle";
import { createMemo, createSignal, For, Show } from "solid-js";

import { Button } from "~/components/ui/button";
import { Skeleton } from "~/components/ui/skeleton";
import { type ReviewDraft, useProject } from "~/providers/project-provider";

import {
  DraftForm,
  ReviewThread,
  sameDraft,
  useReviewActions,
} from "./review-thread";

type StatusFilter = "open" | "closed" | "all";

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
