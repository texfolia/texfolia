import { Checkbox, CheckboxIndicator } from "@ui-sdk/solid/checkbox";
import { Field, FieldLabel } from "@ui-sdk/solid/field";
import { Input } from "@ui-sdk/solid/input";
import { createSignal, For, onCleanup, Show } from "solid-js";

import { Button } from "~/components/ui/button";
import { createSearchWorker } from "~/lib/editor/latex/workers";
import type { ProjectSearchResult } from "~/lib/projects/search";
import { createProjectSearchClient } from "~/lib/projects/search-client";

export function ProjectSearchPanel(props: {
  sources: (signal: AbortSignal) => Promise<{ path: string; text: string }[]>;
  reveal: (path: string, line: number) => void;
}) {
  const [result, setResult] = createSignal<ProjectSearchResult>();
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal("");
  const client = createProjectSearchClient(createSearchWorker);
  let request: AbortController | undefined;

  onCleanup(() => {
    request?.abort();
    client.dispose();
  });

  async function search(form: FormData) {
    const term = String(form.get("query") ?? "");
    if (!term || busy()) return;
    const active = new AbortController();
    request = active;
    setBusy(true);
    setError("");
    try {
      client.sync(await props.sources(active.signal));
      active.signal.throwIfAborted();
      const found = await client.search(term, {
        matchCase: form.get("caseSensitive") === "on",
        regex: form.get("regex") === "on",
      });
      if (!active.signal.aborted) setResult(found);
    } catch (cause) {
      if (!active.signal.aborted) {
        setError(
          cause instanceof Error ? cause.message : "Could not search files.",
        );
      }
    } finally {
      if (request === active) setBusy(false);
    }
  }

  return (
    <section aria-label="Search project files" class="grid gap-3">
      <form
        class="grid gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void search(new FormData(event.currentTarget));
        }}
      >
        <Field>
          <FieldLabel>Search query</FieldLabel>
          <Input name="query" required />
        </Field>
        <div class="flex flex-wrap gap-3">
          <Field class="flex flex-row items-center gap-2">
            <Checkbox name="caseSensitive">
              <CheckboxIndicator />
            </Checkbox>
            <FieldLabel>Case sensitive</FieldLabel>
          </Field>
          <Field class="flex flex-row items-center gap-2">
            <Checkbox name="regex">
              <CheckboxIndicator />
            </Checkbox>
            <FieldLabel>Regular expression</FieldLabel>
          </Field>
        </div>
        <Button type="submit" disabled={busy()}>
          {busy() ? "Searching…" : "Search"}
        </Button>
      </form>
      <Show when={error()}>
        <p role="alert">{error()}</p>
      </Show>
      <Show when={result()}>
        {(found) => (
          <div class="grid gap-2">
            <Show when={found().error}>
              {(message) => <p role="alert">{message()}</p>}
            </Show>
            <Show
              when={!found().error && found().files.length > 0}
              fallback={
                <Show when={!found().error}>
                  <p>No matches.</p>
                </Show>
              }
            >
              <ul class="grid gap-2" aria-label="Search results">
                <For each={found().files}>
                  {(group) => (
                    <li class="grid gap-1">
                      <p>{group.path}</p>
                      <For each={group.matches}>
                        {(match) => (
                          <Button
                            variant="outline"
                            class="h-auto w-full justify-start text-left break-all whitespace-normal"
                            onClick={() => props.reveal(match.path, match.line)}
                          >
                            {match.line}: {match.preview}
                          </Button>
                        )}
                      </For>
                    </li>
                  )}
                </For>
              </ul>
            </Show>
          </div>
        )}
      </Show>
    </section>
  );
}
