import { Field, FieldLabel } from "@ui-sdk/solid/field";
import { createMemo, createSignal, For, Loading, Show } from "solid-js";
import * as v from "valibot";

import { Button } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import {
  gitProvider,
  gitProviders,
  type GitProvider,
} from "#/features/git/providers";
import { gitRemoteSchema } from "#/features/git/schema";
import { loadGitConnections } from "#/features/projects/git";
import { authClient } from "#/lib/auth/client";

export async function authorizeGit(provider: GitProvider, path: string) {
  const { error } = await authClient.linkSocial({
    provider,
    scopes: [...gitProvider(provider).scopes],
    callbackURL: path,
    errorCallbackURL: path,
  });
  if (error)
    throw new Error(error.message ?? "Could not connect the Git provider.");
}

export function GitRemoteForm(props: {
  mode: "import" | "link";
  path: string;
  pending: boolean;
  onSubmit: (remote: string, name: string) => Promise<void>;
}) {
  const [error, setError] = createSignal("");
  const [authorizing, setAuthorizing] = createSignal(false);
  const connections = createMemo(() => loadGitConnections());

  async function submit(form: HTMLFormElement) {
    if (props.pending) return;
    const data = new FormData(form);
    const remote = String(data.get("remote") ?? "").trim();
    const parsed = v.safeParse(gitRemoteSchema, remote);
    if (!parsed.success) {
      setError(parsed.issues[0]?.message ?? "Enter a repository URL.");
      return;
    }
    if (!connections()[parsed.output.provider]) {
      setError(`Connect ${gitProvider(parsed.output.provider).label} first.`);
      return;
    }
    setError("");
    await props.onSubmit(remote, String(data.get("name") ?? "").trim());
  }

  return (
    <div class="grid gap-3">
      <Loading fallback={<p>Loading Git connections…</p>}>
        <div class="flex flex-wrap gap-2">
          <For each={gitProviders}>
            {(provider) => (
              <Show when={!connections()[provider.id]}>
                <Button
                  variant="outline"
                  class="secondary"
                  disabled={props.pending || authorizing()}
                  onClick={async () => {
                    setAuthorizing(true);
                    setError("");
                    try {
                      await authorizeGit(provider.id, props.path);
                    } catch (cause) {
                      setError(
                        cause instanceof Error
                          ? cause.message
                          : "Could not connect the Git account.",
                      );
                    } finally {
                      setAuthorizing(false);
                    }
                  }}
                >
                  Connect {provider.label}
                </Button>
              </Show>
            )}
          </For>
        </div>
      </Loading>
      <form
        class="grid gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void submit(event.currentTarget);
        }}
      >
        <Field class="grid gap-1">
          <FieldLabel>Repository URL</FieldLabel>
          <Input
            class="input"
            name="remote"
            type="url"
            placeholder="https://github.com/owner/repository"
            required
          />
        </Field>
        <Show when={props.mode === "import"}>
          <Field class="grid gap-1">
            <FieldLabel>Project name</FieldLabel>
            <Input class="input" name="name" required />
          </Field>
        </Show>
        <Show when={error()}>
          <p role="alert">{error()}</p>
        </Show>
        <Button
          variant="outline"
          class="primary justify-self-start"
          type="submit"
          disabled={props.pending || authorizing()}
        >
          {props.mode === "link" ? "Link repository" : "Import repository"}
        </Button>
      </form>
    </div>
  );
}
