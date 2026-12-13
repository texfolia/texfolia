import { useLocation, useParams } from "@solidjs/router";
import { httpStatus, useHead } from "@solidjs/web";
import { Button } from "@ui-sdk/solid/button";
import { Field, FieldLabel } from "@ui-sdk/solid/field";
import { Input } from "@ui-sdk/solid/input";
import { createMemo, createSignal, For, Show } from "solid-js";

import {
  loadHostedTemplate,
  copyHostedTemplate,
} from "#/features/projects/templates";

export default function HostedTemplate() {
  const params = useParams();
  const location = useLocation();
  const data = createMemo(async () => {
    if (!params.orgSlug || !params.titleSlug) return null;
    const result = await loadHostedTemplate(params.orgSlug, params.titleSlug);
    if (!result) httpStatus(404);
    return result;
  });
  useHead(() => ({
    tag: "title",
    props: {
      children: `${data()?.template.title ?? "Template not found"} | Texfolia`,
    },
  }));
  const [pending, setPending] = createSignal(false);
  const [error, setError] = createSignal("");

  async function createProject(name: string) {
    if (pending() || !params.orgSlug || !params.titleSlug || !name.trim())
      return;
    setPending(true);
    setError("");
    try {
      const id = await copyHostedTemplate(
        params.orgSlug,
        params.titleSlug,
        name,
      );
      window.location.assign(`/project/${id}`);
    } catch {
      setError("Could not create the project from this template.");
    } finally {
      setPending(false);
    }
  }

  return (
    <main class="mx-auto max-w-3xl px-6 py-12">
      <a class="text-sm underline" href="/templates">
        All templates
      </a>
      <Show
        when={data()}
        fallback={
          <h1 class="mt-4 text-3xl font-semibold">Template not found</h1>
        }
      >
        {(ready) => (
          <>
            <p class="text-muted-foreground mt-5 text-sm">
              {ready().template.organizationName}
            </p>
            <h1 class="mt-1 text-4xl font-semibold tracking-tight">
              {ready().template.title}
            </h1>
            <p class="text-muted-foreground mt-4 whitespace-pre-wrap">
              {ready().template.description}
            </p>
            <Show
              when={ready().signedIn}
              fallback={
                <a
                  class="primary mt-5"
                  href={`/login?${new URLSearchParams({ redirectTo: location.pathname })}`}
                >
                  Sign in to use this template
                </a>
              }
            >
              <form
                class="mt-6 grid max-w-sm gap-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  void createProject(
                    String(new FormData(event.currentTarget).get("name") ?? ""),
                  );
                }}
              >
                <Field class="grid gap-2">
                  <FieldLabel>Project name</FieldLabel>
                  <Input
                    class="input"
                    name="name"
                    defaultValue={ready().template.title}
                    required
                  />
                </Field>
                <Button class="primary" type="submit" disabled={pending()}>
                  Use this template
                </Button>
                <Show when={error()}>
                  {(message) => <p role="alert">{message()}</p>}
                </Show>
              </form>
            </Show>
            <h2 class="mt-8 text-lg font-semibold">Template files</h2>
            <p class="mt-2 text-sm">{ready().template.license}</p>
            <ul class="mt-3 font-mono text-sm">
              <For each={ready().template.paths}>
                {(file) => <li>{file}</li>}
              </For>
            </ul>
          </>
        )}
      </Show>
    </main>
  );
}
