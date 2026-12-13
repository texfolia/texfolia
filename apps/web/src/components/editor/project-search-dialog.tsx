import { Check } from "@lucide/solid";
import { Button } from "@ui-sdk/solid/button";
import { Checkbox, CheckboxIndicator } from "@ui-sdk/solid/checkbox";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@ui-sdk/solid/dialog";
import { Field, FieldLabel } from "@ui-sdk/solid/field";
import { Input } from "@ui-sdk/solid/input";
import { createSignal, For, onCleanup, Show } from "solid-js";

import { createSearchWorker } from "#/lib/editor/latex/workers";
import type { ProjectSearchResult } from "#/lib/projects/search";
import { createProjectSearchClient } from "#/lib/projects/search-client";

export function ProjectSearchDialog(props: {
  sources: (signal: AbortSignal) => Promise<{ path: string; text: string }[]>;
  reveal: (path: string, line: number) => void;
}) {
  const [open, setOpen] = createSignal(false);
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
        matchCase: form.has("case"),
        regex: form.has("regex"),
      });
      if (!active.signal.aborted) setResult(found);
    } catch (cause) {
      if (!active.signal.aborted)
        setError(
          cause instanceof Error
            ? cause.message
            : "Could not search the project.",
        );
    } finally {
      if (request === active) setBusy(false);
    }
  }

  return (
    <Dialog
      open={open()}
      onOpenChange={(next) => {
        if (!next) request?.abort();
        setOpen(next);
      }}
    >
      <DialogTrigger class="secondary">Search project</DialogTrigger>
      <DialogContent class="share-dialog border-control max-h-[85vh] overflow-auto rounded-xl border bg-white p-5 shadow-xl">
        <DialogTitle class="text-xl font-semibold">Search project</DialogTitle>
        <form
          class="my-4 grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void search(new FormData(event.currentTarget));
          }}
        >
          <Field class="grid gap-1">
            <FieldLabel>Find in project</FieldLabel>
            <Input class="input" name="query" type="search" required />
          </Field>
          <div class="flex flex-wrap gap-3">
            <For
              each={[
                { name: "case", label: "Match case" },
                { name: "regex", label: "Regular expression" },
              ]}
            >
              {(option) => (
                <Field class="flex items-center gap-2">
                  <Checkbox
                    name={option.name}
                    class="border-control grid size-5 place-items-center rounded border"
                  >
                    <CheckboxIndicator aria-hidden="true">
                      <Check size={14} strokeWidth={1} />
                    </CheckboxIndicator>
                  </Checkbox>
                  <FieldLabel>{option.label}</FieldLabel>
                </Field>
              )}
            </For>
          </div>
          <Button
            class="primary justify-self-start"
            type="submit"
            disabled={busy()}
          >
            Find matches
          </Button>
        </form>
        <Show when={error() || result()?.error}>
          <p role="alert">{error() || result()?.error}</p>
        </Show>
        <Show when={result()}>
          {(found) => (
            <>
              <p role="status">
                {found().truncated ? "Showing first " : ""}
                {found().total} matches
              </p>
              <For each={found().files}>
                {(file) => (
                  <section class="mt-3">
                    <h3 class="font-semibold">{file.path}</h3>
                    <ul class="grid gap-1">
                      <For each={file.matches}>
                        {(match) => (
                          <li>
                            <Button
                              class="secondary w-full justify-start text-left"
                              onClick={() => {
                                setOpen(false);
                                props.reveal(match.path, match.line);
                              }}
                            >
                              {match.line} · {match.preview}
                            </Button>
                          </li>
                        )}
                      </For>
                    </ul>
                  </section>
                )}
              </For>
            </>
          )}
        </Show>
        <DialogClose class="secondary mt-4">Close</DialogClose>
      </DialogContent>
    </Dialog>
  );
}
