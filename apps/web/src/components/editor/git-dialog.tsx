import { Button } from "@ui-sdk/solid/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@ui-sdk/solid/dialog";
import { Field, FieldLabel } from "@ui-sdk/solid/field";
import { Input } from "@ui-sdk/solid/input";
import { Textarea } from "@ui-sdk/solid/textarea";
import { createSignal, For, Show } from "solid-js";

import {
  authorizeGit,
  GitRemoteForm,
} from "#/components/projects/git-remote-form";
import { SelectField } from "#/components/select-field";
import type { GitResult } from "#/lib/git/schema";
import { suggestCommitMessage } from "#/lib/projects/assistant";
import { changeRepository, type GitRequest } from "#/lib/projects/git";

export function GitDialog(props: {
  projectId: string;
  canWrite: boolean;
  assistantAvailable: boolean;
  onChanged: () => Promise<void>;
  beforeChange: () => Promise<void>;
}) {
  const path = `/project/${props.projectId}`;
  const [open, setOpen] = createSignal(false);
  const [result, setResult] = createSignal<GitResult>();
  const [pending, setPending] = createSignal(false);
  const [unlink, setUnlink] = createSignal(false);
  const [error, setError] = createSignal("");
  const [notice, setNotice] = createSignal("");
  let messageField: HTMLTextAreaElement | undefined;
  const status = () => result()?.status;
  const branches = () => {
    const current = status()?.branch;
    return [
      ...new Set([
        ...(current ? [current] : []),
        ...(status()?.branches ?? []),
      ]),
    ].map((name) => ({ value: name, label: name }));
  };

  async function run(action: GitRequest, after?: () => void) {
    if (pending()) return;
    setPending(true);
    setError("");
    setNotice("");
    try {
      if (props.canWrite && action.kind !== "status")
        await props.beforeChange();
      setResult(await changeRepository(props.projectId, action));
      if (action.kind !== "status" && action.kind !== "diff")
        await props.onChanged();
      after?.();
      setUnlink(false);
      if (action.kind === "push") setNotice("Branch pushed.");
      if (action.kind === "pull") setNotice("Branch pulled.");
      if (action.kind === "commit") setNotice("Changes committed.");
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "The Git operation failed.",
      );
    } finally {
      setPending(false);
    }
  }

  async function suggest() {
    if (pending()) return;
    setPending(true);
    setError("");
    setNotice("");
    try {
      await props.beforeChange();
      const message = await suggestCommitMessage(props.projectId);
      if (messageField) messageField.value = message;
      setNotice("Review the suggested message before committing.");
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not suggest a commit message.",
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog
      open={open()}
      onOpenChange={(next) => {
        if (!next && pending()) return;
        setOpen(next);
        if (next) void run({ kind: "status" });
      }}
    >
      <DialogTrigger class="secondary">Git</DialogTrigger>
      <DialogContent class="share-dialog border-control max-h-[85vh] overflow-auto rounded-xl border bg-white p-5 shadow-xl">
        <DialogTitle class="text-xl font-semibold">Git repository</DialogTitle>
        <Show when={error()}>
          <p role="alert" class="mt-2 whitespace-pre-wrap">
            {error()}
          </p>
        </Show>
        <p role="status">{pending() ? "Working…" : notice()}</p>
        <Show when={status()}>
          {(state) => (
            <div class="mt-3 grid gap-3">
              <Show
                when={state().remote}
                fallback={
                  <>
                    <p>
                      {state().branch
                        ? "This project has local Git history."
                        : "No repository is linked."}
                    </p>
                    <Show when={props.canWrite}>
                      <GitRemoteForm
                        mode="link"
                        path={path}
                        pending={pending()}
                        onSubmit={(remote) => run({ kind: "link", remote })}
                      />
                    </Show>
                  </>
                }
              >
                {(remote) => (
                  <>
                    <a
                      class="break-all underline"
                      href={remote().url.replace(/\.git$/, "")}
                    >
                      {remote().url.replace(/\.git$/, "")}
                    </a>
                    <Show when={props.canWrite}>
                      <div class="flex flex-wrap gap-2">
                        <Button
                          class="secondary"
                          disabled={pending()}
                          onClick={() => run({ kind: "fetch" })}
                        >
                          Fetch branches
                        </Button>
                        <Button
                          class="secondary"
                          disabled={pending()}
                          onClick={() => run({ kind: "pull" })}
                        >
                          Pull
                        </Button>
                        <Button
                          class="secondary"
                          disabled={pending()}
                          onClick={() => run({ kind: "push" })}
                        >
                          Push
                        </Button>
                        <Button
                          class="secondary"
                          disabled={pending()}
                          onClick={async () => {
                            setError("");
                            try {
                              await authorizeGit(remote().provider, path);
                            } catch (cause) {
                              setError(
                                cause instanceof Error
                                  ? cause.message
                                  : "Could not authorize repository access.",
                              );
                            }
                          }}
                        >
                          Connect repository access
                        </Button>
                      </div>
                    </Show>
                  </>
                )}
              </Show>
              <div class="flex flex-wrap gap-2">
                <Button
                  class="secondary"
                  disabled={pending()}
                  onClick={() => run({ kind: "status" })}
                >
                  Refresh status
                </Button>
                <Show when={state().branch}>
                  <Button
                    class="secondary"
                    disabled={pending()}
                    onClick={() => run({ kind: "diff" })}
                  >
                    Show diff
                  </Button>
                </Show>
              </div>
              <Show when={state().branch}>
                <p>
                  Current branch <strong>{state().branch}</strong>
                </p>
                <Show when={state().changes.length > 0}>
                  <ul class="grid gap-1 text-sm" aria-label="File changes">
                    <For each={state().changes}>
                      {(change) => (
                        <li>
                          {change.status} · {change.path}
                        </li>
                      )}
                    </For>
                  </ul>
                </Show>
                <Show when={result()?.diff}>
                  {(diff) => (
                    <pre class="bg-muted max-h-64 overflow-auto rounded p-2 text-xs">
                      {diff()}
                    </pre>
                  )}
                </Show>
                <Show when={props.canWrite && state().remote}>
                  <form
                    class="flex flex-wrap items-end gap-2"
                    onSubmit={(event) => {
                      event.preventDefault();
                      const name = String(
                        new FormData(event.currentTarget).get("branch") ?? "",
                      );
                      if (name) void run({ kind: "checkout", name });
                    }}
                  >
                    <SelectField
                      name="branch"
                      label="Switch branch"
                      choices={branches()}
                      initial={state().branch ?? undefined}
                    />
                    <Button
                      class="secondary"
                      type="submit"
                      disabled={pending()}
                    >
                      Switch branch
                    </Button>
                  </form>
                  <form
                    class="flex flex-wrap items-end gap-2"
                    onSubmit={(event) => {
                      event.preventDefault();
                      const form = event.currentTarget;
                      const name = String(
                        new FormData(form).get("branch") ?? "",
                      );
                      void run({ kind: "branch", name }, () => form.reset());
                    }}
                  >
                    <Field class="grid gap-1">
                      <FieldLabel>New branch name</FieldLabel>
                      <Input class="input" name="branch" required />
                    </Field>
                    <Button
                      class="secondary"
                      type="submit"
                      disabled={pending()}
                    >
                      Create branch
                    </Button>
                  </form>
                  <form
                    class="grid gap-2"
                    onSubmit={(event) => {
                      event.preventDefault();
                      const form = event.currentTarget;
                      const message = String(
                        new FormData(form).get("message") ?? "",
                      );
                      void run({ kind: "commit", message }, () => form.reset());
                    }}
                  >
                    <Field class="grid gap-1">
                      <FieldLabel>Commit message</FieldLabel>
                      <Textarea
                        class="input"
                        name="message"
                        ref={(element) => {
                          messageField = element;
                        }}
                        required
                      />
                    </Field>
                    <Show when={props.assistantAvailable}>
                      <Button
                        class="secondary justify-self-start"
                        disabled={pending()}
                        onClick={suggest}
                      >
                        Suggest commit message
                      </Button>
                    </Show>
                    <Button
                      class="primary justify-self-start"
                      type="submit"
                      disabled={pending()}
                    >
                      Commit changes
                    </Button>
                  </form>
                </Show>
                <Show when={state().commits.length > 0}>
                  <h3 class="font-semibold">Recent commits</h3>
                  <ol class="grid gap-2 text-sm">
                    <For each={state().commits}>
                      {(commit) => (
                        <li>
                          <code>{commit.oid.slice(0, 8)}</code> {commit.message}{" "}
                          · {commit.author}
                        </li>
                      )}
                    </For>
                  </ol>
                </Show>
              </Show>
              <Show when={props.canWrite && (state().remote || state().branch)}>
                <Show
                  when={unlink()}
                  fallback={
                    <Button
                      class="secondary justify-self-start"
                      disabled={pending()}
                      onClick={() => setUnlink(true)}
                    >
                      {state().remote
                        ? "Unlink repository"
                        : "Remove stored history"}
                    </Button>
                  }
                >
                  <p>
                    Remove the local Git history? Project files stay in
                    Texfolia.
                  </p>
                  <div class="flex gap-2">
                    <Button
                      class="secondary"
                      disabled={pending()}
                      onClick={() => setUnlink(false)}
                    >
                      Cancel
                    </Button>
                    <Button
                      class="primary"
                      disabled={pending()}
                      onClick={() => run({ kind: "unlink" })}
                    >
                      Remove history
                    </Button>
                  </div>
                </Show>
              </Show>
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
