import { Field, FieldLabel } from "@ui-sdk/solid/field";
import { Input } from "@ui-sdk/solid/input";
import { createMemo, createSignal, For, Loading, Show } from "solid-js";
import * as v from "valibot";

import { Button } from "~/components/ui/button";
import { Skeleton } from "~/components/ui/skeleton";
import { loadGitConnections } from "~/data/projects/git";
import { authClient } from "~/lib/auth/client";
import {
  gitProvider,
  gitProviders,
  type GitProvider,
} from "~/lib/git/providers";
import { gitRemoteSchema } from "~/lib/git/schema";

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
      <Loading
        fallback={
          <div class="flex flex-wrap gap-2">
            <For each={gitProviders}>
              {(provider) => (
                <span class="relative inline-flex" inert>
                  <Button class="invisible" variant="outline" disabled>
                    Connect {provider.label}
                  </Button>
                  <Skeleton class="absolute inset-0" />
                </span>
              )}
            </For>
          </div>
        }
      >
        <div class="flex flex-wrap gap-2">
          <For each={gitProviders}>
            {(provider) => (
              <Show when={!connections()[provider.id]}>
                <Button
                  variant="outline"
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
            name="remote"
            type="url"
            placeholder="https://github.com/owner/repository"
            required
          />
        </Field>
        <Show when={props.mode === "import"}>
          <Field class="grid gap-1">
            <FieldLabel>Project name</FieldLabel>
            <Input name="name" required />
          </Field>
        </Show>
        <Show when={error()}>
          <p role="alert">{error()}</p>
        </Show>
        <Button
          class="justify-self-start"
          type="submit"
          disabled={props.pending || authorizing()}
        >
          {props.mode === "link" ? "Link repository" : "Import repository"}
        </Button>
      </form>
    </div>
  );
}
