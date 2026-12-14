import { revalidate } from "@solidjs/router";
import { Field, FieldLabel } from "@ui-sdk/solid/field";
import { Textarea } from "@ui-sdk/solid/textarea";
import { createMemo, createSignal, For, Loading, Show } from "solid-js";

import { Button } from "#/components/ui/button";
import type { CommentAnchor } from "#/features/collaboration/comments/anchor";
import { maxCommentLength } from "#/features/collaboration/comments/project-comments.schema";
import { renderPlainTextMentions } from "#/features/collaboration/mentions/tokens";
import {
  changeComment,
  loadComments,
  type CommentAction,
  type CommentSelection,
} from "#/features/projects/comments";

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
      <Field>
        <FieldLabel>{props.label}</FieldLabel>
        <Textarea
          name="body"
          defaultValue={props.initial}
          maxlength={maxCommentLength}
          required
        />
      </Field>
      <Button type="submit" disabled={props.pending} class="justify-self-start">
        {props.button}
      </Button>
    </form>
  );
}

export function CollaborationPanel(props: {
  projectId: string;
  active: boolean;
  selection: CommentSelection | undefined;
  paths: ReadonlyMap<string, string>;
  onClearSelection: () => void;
  onOpenFile: (id: string, anchor: CommentAnchor) => void;
}) {
  const [pending, setPending] = createSignal(false);
  const [error, setError] = createSignal("");
  const [editing, setEditing] = createSignal<string>();
  const [confirm, setConfirm] = createSignal<CommentAction>();
  const result = createMemo(() =>
    props.active ? loadComments(props.projectId) : undefined,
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
    <section aria-label="Comments" class="grid gap-3">
      <Show when={error()}>
        <p role="alert">{error()}</p>
      </Show>
      <Loading fallback={<p>Loading comments…</p>}>
        <Show when={result()}>
          {(data) => (
            <>
              <Show when={data().canComment && props.selection} keyed>
                {(selection) => (
                  <section class="grid gap-2">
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
              <div class="grid gap-3">
                <For each={data().threads} fallback={<p>No comments yet.</p>}>
                  {(thread) => (
                    <article class="border-border grid gap-2 border p-3">
                      <div class="flex flex-wrap items-center gap-2">
                        <Button
                          variant="outline"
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
                          <section class="border-border grid gap-2 border-t pt-2">
                            <p>{comment.authorName}</p>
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
                              <div class="flex flex-wrap gap-2">
                                <Show when={comment.authorId === data().userId}>
                                  <Button
                                    variant="outline"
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
                                  variant="outline"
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
                        <div class="flex flex-wrap gap-2">
                          <Button
                            variant="outline"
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
                              variant="outline"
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
            class="border-border grid gap-2 border p-3"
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
                variant="outline"
                disabled={pending()}
                onClick={() => setConfirm(undefined)}
              >
                Keep it
              </Button>
              <Button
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
    </section>
  );
}
