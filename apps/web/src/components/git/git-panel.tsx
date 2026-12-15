import { Field, FieldLabel } from "@ui-sdk/solid/field";
import { Textarea } from "@ui-sdk/solid/textarea";
import { createSignal, For, onSettled, Show } from "solid-js";

import { authorizeGit, GitRemoteForm } from "~/components/git/git-remote-form";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { SelectField } from "~/components/ui/select-field";
import { suggestCommitMessage } from "~/data/projects/assistant";
import { changeRepository, type GitRequest } from "~/data/projects/git";
import type { GitResult } from "~/features/git/schema";

export function GitPanel(props: {
  projectId: string;
  canWrite: boolean;
  onChanged: () => Promise<void>;
  beforeChange: () => Promise<void>;
}) {
  const path = `/project/${props.projectId}`;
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

  onSettled(() => {
    void run({ kind: "status" });
  });

  return (
    <section aria-label="Git repository" class="grid gap-3">
      <Show when={error()}>
        <p role="alert" class="whitespace-pre-wrap">
          {error()}
        </p>
      </Show>
      <p role="status">{pending() ? "Working…" : notice()}</p>
      <Show when={status()}>
        {(state) => (
          <div class="grid gap-3">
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
                    class="break-all"
                    href={remote().url.replace(/\.git$/, "")}
                  >
                    {remote().url.replace(/\.git$/, "")}
                  </a>
                  <Show when={props.canWrite}>
                    <div class="flex flex-wrap gap-2">
                      <Button
                        variant="outline"
                        disabled={pending()}
                        onClick={() => run({ kind: "fetch" })}
                      >
                        Fetch branches
                      </Button>
                      <Button
                        variant="outline"
                        disabled={pending()}
                        onClick={() => run({ kind: "pull" })}
                      >
                        Pull
                      </Button>
                      <Button
                        variant="outline"
                        disabled={pending()}
                        onClick={() => run({ kind: "push" })}
                      >
                        Push
                      </Button>
                      <Button
                        variant="outline"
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
                variant="outline"
                disabled={pending()}
                onClick={() => run({ kind: "status" })}
              >
                Refresh status
              </Button>
              <Show when={state().branch}>
                <Button
                  variant="outline"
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
                <ul class="grid gap-1" aria-label="File changes">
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
                  <pre class="max-h-64 overflow-auto p-2">{diff()}</pre>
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
                  <Button variant="outline" type="submit" disabled={pending()}>
                    Switch branch
                  </Button>
                </form>
                <form
                  class="flex flex-wrap items-end gap-2"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const form = event.currentTarget;
                    const name = String(new FormData(form).get("branch") ?? "");
                    void run({ kind: "branch", name }, () => form.reset());
                  }}
                >
                  <Field>
                    <FieldLabel>New branch name</FieldLabel>
                    <Input name="branch" required />
                  </Field>
                  <Button variant="outline" type="submit" disabled={pending()}>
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
                  <Field>
                    <FieldLabel>Commit message</FieldLabel>
                    <Textarea
                      name="message"
                      ref={(element) => {
                        messageField = element;
                      }}
                      required
                    />
                  </Field>
                  <Button
                    variant="outline"
                    class="justify-self-start"
                    disabled={pending()}
                    onClick={suggest}
                  >
                    Suggest commit message
                  </Button>
                  <Button
                    class="justify-self-start"
                    type="submit"
                    disabled={pending()}
                  >
                    Commit changes
                  </Button>
                </form>
              </Show>
              <Show when={state().commits.length > 0}>
                <h3>Recent commits</h3>
                <ol class="grid gap-2">
                  <For each={state().commits}>
                    {(commit) => (
                      <li>
                        <code>{commit.oid.slice(0, 8)}</code> {commit.message} ·{" "}
                        {commit.author}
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
                    variant="outline"
                    class="justify-self-start"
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
                  Remove the local Git history? Project files stay in Texfolia.
                </p>
                <div class="flex gap-2">
                  <Button
                    variant="outline"
                    disabled={pending()}
                    onClick={() => setUnlink(false)}
                  >
                    Cancel
                  </Button>
                  <Button
                    data-agent-confirm="Removes the linked Git history from this project"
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
    </section>
  );
}
