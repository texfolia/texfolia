import { Button } from "#/components/ui/button";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@ui-sdk/solid/dialog";
import { Field, FieldLabel } from "@ui-sdk/solid/field";
import { Input } from "#/components/ui/input";
import { createSignal, For, Show } from "solid-js";
import * as v from "valibot";

import { mebibyte } from "#/features/billing/plans";
import { importProject } from "#/features/projects/load";
import { sourcePathSchema } from "#/features/projects/path-policy";
import {
  encodeSource,
  maxSourceFileBytes,
  maxSourceProjectBytes,
  sourceFileKind,
} from "#/lib/storage";

export function ProjectImportForm() {
  const [files, setFiles] = createSignal<File[]>([]);
  const [name, setName] = createSignal("");
  const [pending, setPending] = createSignal(false);
  const [error, setError] = createSignal("");
  const [open, setOpen] = createSignal(false);
  let filesInput: HTMLInputElement | undefined;
  let folderInput: HTMLInputElement | undefined;

  function choose(input: HTMLInputElement) {
    const next = Array.from(input.files ?? []);
    input.value = "";
    if (!next.length) return;
    if (next.length > 400) {
      setError("Choose at most 400 files.");
      return;
    }
    if (next.some((file) => file.size > maxSourceFileBytes)) {
      setError(
        `Each file must be ${maxSourceFileBytes / mebibyte} MiB or smaller.`,
      );
      return;
    }
    if (
      next.reduce((size, file) => size + file.size, 0) > maxSourceProjectBytes
    ) {
      setError(
        `Project files must total ${maxSourceProjectBytes / mebibyte} MiB or less.`,
      );
      return;
    }
    setError("");
    setFiles(next);
    if (!name()) {
      const first = next[0];
      setName(
        first?.webkitRelativePath.split("/")[0] ||
          first?.name.replace(/\.[^.]+$/, "") ||
          "",
      );
    }
  }

  async function submit(projectName: string) {
    if (pending() || !files().length) return;
    setPending(true);
    setError("");
    try {
      const sources = [];
      for (const file of files()) {
        const path = file.webkitRelativePath
          ? file.webkitRelativePath.split("/").slice(1).join("/")
          : file.name;
        const parsed = v.safeParse(sourcePathSchema, path);
        if (!parsed.success)
          throw new Error(`${path}: ${parsed.issues[0]?.message}`);
        sources.push({
          path: parsed.output,
          kind: sourceFileKind(file),
          content: encodeSource(new Uint8Array(await file.arrayBuffer())),
        });
      }
      const id = await importProject({ name: projectName, files: sources });
      window.location.assign(`/project/${id}`);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Project import failed.",
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog
      open={open()}
      onOpenChange={(value) => {
        if (!pending()) setOpen(value);
      }}
    >
      <DialogTrigger class="secondary mb-5">Import files</DialogTrigger>
      <DialogBackdrop />
      <DialogContent class="border-control bg-background text-foreground rounded-xl border p-5 shadow-xl">
        <DialogTitle class="text-xl font-semibold">
          Import project files
        </DialogTitle>
        <DialogDescription class="mt-2 text-sm">
          Choose up to 400 files or a folder containing your project.
        </DialogDescription>
        <form
          class="mt-4 grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            const fields = new FormData(event.currentTarget);
            void submit(String(fields.get("name") ?? ""));
          }}
        >
          <div class="flex flex-wrap gap-2">
            <Button variant="outline"
              class="secondary"
              type="button"
              disabled={pending()}
              onClick={() => filesInput?.click()}
            >
              Choose files
            </Button>
            <Button variant="outline"
              class="secondary"
              type="button"
              disabled={pending()}
              onClick={() => folderInput?.click()}
            >
              Choose folder
            </Button>
          </div>
          <Input
            class="hidden"
            type="file"
            multiple
            aria-label="Project files"
            ref={(element) => {
              filesInput = element;
            }}
            onChange={(event) => choose(event.currentTarget)}
          />
          <Input
            class="hidden"
            type="file"
            multiple
            aria-label="Project folder"
            ref={(element) => {
              folderInput = element;
              element.setAttribute("webkitdirectory", "");
            }}
            onChange={(event) => choose(event.currentTarget)}
          />
          <Show when={files().length > 0}>
            <ul class="border-border max-h-40 overflow-auto rounded border p-2 text-sm">
              <For each={files()}>
                {(file) => <li>{file.webkitRelativePath || file.name}</li>}
              </For>
            </ul>
          </Show>
          <Field class="grid gap-1">
            <FieldLabel>Project name</FieldLabel>
            <Input
              class="input"
              name="name"
              defaultValue={name()}
              required
              disabled={pending()}
            />
          </Field>
          <Show when={error()}>
            <p role="alert">{error()}</p>
          </Show>
          <div class="flex gap-2">
            <DialogClose class="secondary" disabled={pending()}>
              Cancel
            </DialogClose>
            <Button variant="outline"
              class="primary"
              type="submit"
              disabled={pending() || !files().length}
            >
              Create project
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
