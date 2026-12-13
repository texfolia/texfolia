import { revalidate } from "@solidjs/router";
import { Button } from "@ui-sdk/solid/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
} from "@ui-sdk/solid/dialog";
import { Field, FieldLabel } from "@ui-sdk/solid/field";
import { Textarea } from "@ui-sdk/solid/textarea";
import { createMemo, createSignal, For, Loading, Show } from "solid-js";

import type { CommentAnchor } from "#/lib/comments/anchor";
import { maxCommentLength } from "#/lib/comments/project-comments.schema";
import { renderPlainTextMentions } from "#/lib/mentions/tokens";
import {
  changeComment,
  loadComments,
  type CommentAction,
  type CommentSelection,
} from "#/lib/projects/comments";

function CommentForm(props: {
  label: string;
  button: string;
  initial?: string;
  pending: boolean;
  onSubmit: (body: string) => Promise<boolean>;
}) {
  return (
    <form
      class="grid gap-2"
      onSubmit={async (event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const body = String(new FormData(form).get("body") ?? "");
        if (body.trim() && (await props.onSubmit(body))) form.reset();
      }}
    >
      <Field class="grid gap-1">
        <FieldLabel>{props.label}</FieldLabel>
        <Textarea
          class="border-control rounded border p-2"
          name="body"
          defaultValue={props.initial}
          maxlength={maxCommentLength}
          required
        />
      </Field>
      <Button
        class="primary justify-self-start"
        type="submit"
        disabled={props.pending}
      >
        {props.button}
      </Button>
    </form>
  );
}

export function CommentsDialog(props: {
  projectId: string;
  open: boolean;
  selection: CommentSelection | undefined;
  paths: ReadonlyMap<string, string>;
  onClose: () => void;
  onClearSelection: () => void;
  onOpenFile: (id: string, anchor: CommentAnchor) => void;
}) {
  const [pending, setPending] = createSignal(false);
  const [error, setError] = createSignal("");
  const [editing, setEditing] = createSignal<string>();
  const [confirm, setConfirm] = createSignal<CommentAction>();
  const result = createMemo(() =>
    props.open ? loadComments(props.projectId) : undefined,
  );

  async function submit(action: CommentAction) {
    if (pending()) return false;
    setPending(true);
    setError("");
    try {
      await changeComment(action);
      await revalidate(loadComments.keyFor(props.projectId));
      return true;
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not save the comment.",
      );
      return false;
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog
      open={props.open}
      onOpenChange={(open) => {
        if (!open && !pending()) {
          setError("");
          setEditing(undefined);
          setConfirm(undefined);
          props.onClose();
        }
      }}
    >
      <DialogContent class="share-dialog border-control max-h-[85vh] overflow-auto rounded-xl border bg-white p-5 shadow-xl">
        <DialogTitle class="text-xl font-semibold">Comments</DialogTitle>
        <Show when={error()}>
          <p role="alert" class="mt-3">
            {error()}
          </p>
        </Show>
        <Loading fallback={<p class="mt-3">Loading comments…</p>}>
          <Show when={result()}>
            {(data) => (
              <>
                <Show when={data().canComment && props.selection} keyed>
                  {(selection) => (
                    <section class="mt-4 grid gap-2">
                      <blockquote class="border-border border-l-2 pl-3">
                        {selection.quote}
                      </blockquote>
                      <CommentForm
                        label="New comment"
                        button="Post comment"
                        pending={pending()}
                        onSubmit={async (body) => {
                          const ok = await submit({
                            ...selection,
                            type: "create",
                            projectId: props.projectId,
                            body,
                          });
                          if (ok) props.onClearSelection();
                          return ok;
                        }}
                      />
                    </section>
                  )}
                </Show>
                <div class="mt-4 grid gap-4">
                  <For each={data().threads} fallback={<p>No comments yet.</p>}>
                    {(thread) => (
                      <article class="border-border grid gap-2 rounded border p-3">
                        <div class="flex flex-wrap items-center gap-2">
                          <Button
                            class="secondary"
                            onClick={() =>
                              props.onOpenFile(thread.nodeId, {
                                anchorStart: thread.anchorStart,
                                anchorEnd: thread.anchorEnd,
                              })
                            }
                          >
                            {props.paths.get(thread.nodeId) ?? "Open source"}
                          </Button>
                          <Show when={thread.resolvedAt}>
                            <span>Resolved</span>
                          </Show>
                        </div>
                        <blockquote class="border-border border-l-2 pl-3">
                          {thread.quote}
                        </blockquote>
                        <For each={thread.comments}>
                          {(comment) => (
                            <section class="border-divider grid gap-2 border-t pt-2">
                              <p class="font-medium">{comment.authorName}</p>
                              <Show
                                when={editing() === comment.id}
                                fallback={
                                  <p class="whitespace-pre-wrap">
                                    {renderPlainTextMentions(
                                      comment.body,
                                      (id, name) =>
                                        data().mentions[id]?.name ?? name,
                                    )}
                                  </p>
                                }
                              >
                                <CommentForm
                                  label="Edit comment"
                                  button="Save comment"
                                  initial={comment.body}
                                  pending={pending()}
                                  onSubmit={async (body) => {
                                    const ok = await submit({
                                      type: "edit",
                                      projectId: props.projectId,
                                      commentId: comment.id,
                                      body,
                                    });
                                    if (ok) setEditing(undefined);
                                    return ok;
                                  }}
                                />
                              </Show>
                              <Show
                                when={
                                  data().canComment &&
                                  (data().canModerate ||
                                    comment.authorId === data().userId)
                                }
                              >
                                <div class="flex gap-2">
                                  <Show
                                    when={comment.authorId === data().userId}
                                  >
                                    <Button
                                      class="secondary"
                                      onClick={() =>
                                        setEditing(
                                          editing() === comment.id
                                            ? undefined
                                            : comment.id,
                                        )
                                      }
                                    >
                                      {editing() === comment.id
                                        ? "Cancel edit"
                                        : "Edit comment"}
                                    </Button>
                                  </Show>
                                  <Button
                                    class="secondary"
                                    onClick={() =>
                                      setConfirm({
                                        type: "remove-comment",
                                        projectId: props.projectId,
                                        commentId: comment.id,
                                      })
                                    }
                                  >
                                    Delete comment
                                  </Button>
                                </div>
                              </Show>
                            </section>
                          )}
                        </For>
                        <Show when={data().canComment}>
                          <CommentForm
                            label="Reply"
                            button="Post reply"
                            pending={pending()}
                            onSubmit={(body) =>
                              submit({
                                type: "reply",
                                projectId: props.projectId,
                                threadId: thread.id,
                                body,
                              })
                            }
                          />
                          <div class="flex gap-2">
                            <Button
                              class="secondary"
                              disabled={pending()}
                              onClick={() =>
                                submit({
                                  type: "resolve",
                                  projectId: props.projectId,
                                  threadId: thread.id,
                                  resolved: !thread.resolvedAt,
                                })
                              }
                            >
                              {thread.resolvedAt
                                ? "Reopen thread"
                                : "Resolve thread"}
                            </Button>
                            <Show
                              when={
                                data().canModerate ||
                                thread.createdBy === data().userId
                              }
                            >
                              <Button
                                class="secondary"
                                onClick={() =>
                                  setConfirm({
                                    type: "remove-thread",
                                    projectId: props.projectId,
                                    threadId: thread.id,
                                  })
                                }
                              >
                                Delete thread
                              </Button>
                            </Show>
                          </div>
                        </Show>
                      </article>
                    )}
                  </For>
                </div>
              </>
            )}
          </Show>
        </Loading>
        <Show when={confirm()}>
          {(action) => (
            <div
              class="mt-4 grid gap-2"
              role="group"
              aria-label="Confirm comment deletion"
            >
              <p>
                Delete this{" "}
                {action().type === "remove-thread"
                  ? "thread and all its replies"
                  : "comment"}
                ?
              </p>
              <div class="flex gap-2">
                <Button
                  class="secondary"
                  disabled={pending()}
                  onClick={() => setConfirm(undefined)}
                >
                  Keep it
                </Button>
                <Button
                  class="primary"
                  disabled={pending()}
                  onClick={async () => {
                    if (await submit(action())) setConfirm(undefined);
                  }}
                >
                  Confirm deletion
                </Button>
              </div>
            </div>
          )}
        </Show>
        <DialogClose class="secondary mt-4" disabled={pending()}>
          Close
        </DialogClose>
      </DialogContent>
    </Dialog>
  );
}
