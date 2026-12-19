import {
  FilePlus2,
  FileText,
  FolderUp,
  GitBranch,
  Plus,
  Upload,
  X,
} from "@lucide/solid";
import { revalidate, useNavigate } from "@solidjs/router";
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
import {
  createFileInputController,
  FileInput,
  FileInputDropzone,
  FileInputItem,
  FileInputItemRemove,
  FileInputList,
  FileInputTrigger,
  formatFileSize,
  relativePath,
} from "@ui-sdk/solid/file-input";
import { Input } from "@ui-sdk/solid/input";
import { Radio, RadioGroup, RadioIndicator } from "@ui-sdk/solid/radio";
import { createSignal, For, Match, Show, Switch } from "solid-js";
import * as v from "valibot";

import { GitRemoteForm } from "~/components/project/git-remote-form";
import { Button } from "~/components/ui/button";
import {
  addProject,
  importProject,
  loadProjects,
  loadRecentProjects,
} from "~/data/load-project";
import { importGitProject } from "~/data/project-git";
import { mebibyte } from "~/lib/billing/plans";
import { sourcePathSchema } from "~/lib/projects/path-policy";
import { projectUploadPaths } from "~/lib/projects/upload-paths";
import {
  encodeSource,
  maxSourceFileBytes,
  maxSourceProjectBytes,
  sourceFileKind,
} from "~/lib/source-files";

import buttonStyles from "~/components/ui/button.module.css";

const maxUploadFiles = 400;

const modes = [
  {
    value: "blank",
    label: "Blank",
    hint: "An empty project",
    icon: FilePlus2,
  },
  {
    value: "upload",
    label: "Upload",
    hint: "Files or a folder",
    icon: Upload,
  },
  {
    value: "git",
    label: "Git",
    hint: "Import a repository",
    icon: GitBranch,
  },
] as const;

type Mode = (typeof modes)[number]["value"];

function isMode(value: unknown): value is Mode {
  return modes.some((mode) => mode.value === value);
}

function message(cause: unknown, fallback: string) {
  return cause instanceof Error ? cause.message : fallback;
}

/**
 * The "New project" button and its dialog: start from a blank project, from
 * files or a folder dropped or chosen here, or from a Git repository.
 */
export function NewProjectDialog() {
  const navigate = useNavigate();
  const [open, setOpen] = createSignal(false);
  const [mode, setMode] = createSignal<Mode>("blank");
  const [pending, setPending] = createSignal(false);
  const [error, setError] = createSignal("");

  const [files, setFiles] = createSignal<File[]>([]);
  const [uploadName, setUploadName] = createSignal("");
  const folderPicker = createFileInputController();

  async function run(task: () => Promise<string>, fallback: string) {
    if (pending()) return;
    setPending(true);
    setError("");
    try {
      const id = await task();
      revalidate([loadProjects.key, loadRecentProjects.key]);
      navigate(`/project/${id}`);
    } catch (cause) {
      setError(message(cause, fallback));
      setPending(false);
    }
  }

  function choose(next: File[]) {
    if (next.length > maxUploadFiles) {
      setError(`Choose at most ${maxUploadFiles} files.`);
      return false;
    }
    if (
      next.reduce((size, file) => size + file.size, 0) > maxSourceProjectBytes
    ) {
      setError(
        `Project files must total ${maxSourceProjectBytes / mebibyte} MiB or less.`,
      );
      return false;
    }
    setError("");
    setFiles(next);
    if (!uploadName())
      setUploadName(projectUploadPaths(next.map(relativePath)).name);
    return true;
  }

  async function upload() {
    const { paths } = projectUploadPaths(files().map(relativePath));
    const sources = [];
    for (const [index, file] of files().entries()) {
      const path = paths[index] ?? file.name;
      const parsed = v.safeParse(sourcePathSchema, path);
      if (!parsed.success)
        throw new Error(`${path}: ${parsed.issues[0]?.message}`);
      sources.push({
        path: parsed.output,
        kind: sourceFileKind(file),
        content: encodeSource(new Uint8Array(await file.arrayBuffer())),
      });
    }
    return importProject({ name: uploadName().trim(), files: sources });
  }

  return (
    <Dialog
      open={open()}
      onOpenChange={(next) => {
        if (pending()) return;
        setOpen(next);
        if (!next) {
          setError("");
          setFiles([]);
          setUploadName("");
          setMode("blank");
        }
      }}
    >
      <DialogTrigger
        data-variant="default"
        data-size="default"
        class={[buttonStyles.button, "max-sm:h-10"]}
      >
        <Plus aria-hidden="true" />
        New project
      </DialogTrigger>
      <DialogBackdrop />
      <DialogContent class="w-[min(34rem,calc(100%-2rem))] gap-4">
        <div class="flex items-start justify-between gap-4">
          <div class="grid gap-1">
            <DialogTitle class="text-lg font-semibold">New project</DialogTitle>
            <DialogDescription class="text-muted-foreground text-sm">
              Start blank, upload your files, or import a Git repository.
            </DialogDescription>
          </div>
          <DialogClose
            aria-label="Close"
            disabled={pending()}
            data-variant="ghost"
            data-size="icon-sm"
            class={buttonStyles.button}
          >
            <X aria-hidden="true" />
          </DialogClose>
        </div>
        <RadioGroup
          aria-label="Start from"
          value={mode()}
          onValueChange={(value) => {
            if (!isMode(value)) return;
            setMode(value);
            setError("");
          }}
          disabled={pending()}
          class="grid grid-cols-3 gap-2"
        >
          <For each={modes}>
            {(option) => (
              <label class="border-border hover:bg-muted/50 has-[[data-checked]]:border-primary has-[[data-checked]]:bg-muted/60 has-[[data-focus-visible]]:ring-ring/30 relative flex cursor-pointer flex-col gap-2 rounded-lg border p-3 transition-colors has-[[data-disabled]]:cursor-not-allowed has-[[data-disabled]]:opacity-60 has-[[data-focus-visible]]:ring-3">
                <option.icon aria-hidden="true" class="size-5" />
                <span class="grid gap-0.5">
                  <span class="text-sm font-medium">{option.label}</span>
                  <span class="text-muted-foreground text-xs leading-snug">
                    {option.hint}
                  </span>
                </span>
                <Radio value={option.value} class="absolute end-3 top-3">
                  <RadioIndicator />
                </Radio>
              </label>
            )}
          </For>
        </RadioGroup>
        <Switch>
          <Match when={mode() === "blank"}>
            <form
              class="grid gap-4"
              onSubmit={(event) => {
                event.preventDefault();
                const name = String(
                  new FormData(event.currentTarget).get("name") ?? "",
                ).trim();
                if (name)
                  void run(
                    () => addProject(name, crypto.randomUUID()),
                    "Could not create the project. Try again.",
                  );
              }}
            >
              <Field class="grid gap-2">
                <FieldLabel>Project name</FieldLabel>
                <Input
                  name="name"
                  placeholder="Untitled paper"
                  required
                  autofocus
                  disabled={pending()}
                />
              </Field>
              <Button
                type="submit"
                class="justify-self-end"
                disabled={pending()}
              >
                Create project
              </Button>
            </form>
          </Match>

          <Match when={mode() === "upload"}>
            <form
              class="grid gap-4"
              onSubmit={(event) => {
                event.preventDefault();
                if (files().length && uploadName().trim())
                  void run(upload, "Project import failed.");
              }}
            >
              <FileInput
                multiple
                maxSize={maxSourceFileBytes}
                disabled={pending()}
                value={files()}
                onValueChange={(next, details) => {
                  if (!choose(next)) details.cancel();
                }}
                onReject={(rejected) => {
                  const reasons = rejected.flatMap((item) => item.reasons);
                  setError(
                    reasons.includes("file-too-large")
                      ? `Each file must be ${maxSourceFileBytes / mebibyte} MiB or smaller.`
                      : "Some files could not be added.",
                  );
                }}
                class="grid max-w-none gap-3"
              >
                <FileInputDropzone class="data-dragging:border-primary gap-1 rounded-lg py-8">
                  <FolderUp aria-hidden="true" />
                  <p>Drop a project folder or files here</p>
                  <p class="text-muted-foreground text-xs">
                    Up to {maxUploadFiles} files,{" "}
                    {maxSourceProjectBytes / mebibyte} MiB in all.
                  </p>
                  <div class="mt-3 flex flex-wrap justify-center gap-2">
                    <FileInputTrigger
                      data-variant="outline"
                      data-size="sm"
                      class={buttonStyles.button}
                    >
                      Choose files
                    </FileInputTrigger>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={pending()}
                      onClick={() => folderPicker.open()}
                    >
                      Choose folder
                    </Button>
                  </div>
                </FileInputDropzone>
                <Show when={files().length > 0}>
                  <FileInputList
                    aria-label="Files to upload"
                    class="border-border max-h-40 overflow-y-auto rounded-lg border p-1"
                  >
                    <FileInputItem class="flex items-center gap-2 rounded-lg px-2 py-1 text-sm">
                      {({ file }) => (
                        <>
                          <FileText
                            aria-hidden="true"
                            class="text-muted-foreground size-4 shrink-0"
                          />
                          <span class="min-w-0 flex-1 truncate">
                            {relativePath(file)}
                          </span>
                          <span class="text-muted-foreground text-xs">
                            {formatFileSize(file.size)}
                          </span>
                          <FileInputItemRemove class="text-muted-foreground hover:text-foreground">
                            <X aria-hidden="true" class="size-3.5" />
                          </FileInputItemRemove>
                        </>
                      )}
                    </FileInputItem>
                  </FileInputList>
                </Show>
              </FileInput>
              {/* A folder picker replaces the files chosen so far. */}
              <FileInput
                directory
                controller={folderPicker}
                disabled={pending()}
                onValueChange={(next, details) => {
                  details.cancel();
                  setUploadName("");
                  choose(next);
                }}
              />
              <Field class="grid gap-2">
                <FieldLabel>Project name</FieldLabel>
                <Input
                  name="name"
                  required
                  disabled={pending()}
                  value={uploadName()}
                  onValueChange={(value) => setUploadName(value)}
                />
              </Field>
              <Button
                type="submit"
                class="justify-self-end"
                disabled={pending() || !files().length}
              >
                Create project
              </Button>
            </form>
          </Match>

          <Match when={mode() === "git"}>
            <GitRemoteForm
              mode="import"
              path="/projects"
              pending={pending()}
              onSubmit={(remote, name) =>
                run(
                  async () => (await importGitProject(name, remote)).projectId,
                  "The Git repository could not be imported.",
                )
              }
            />
          </Match>
        </Switch>
        <Show when={error()}>
          <p role="alert" class="text-destructive text-sm">
            {error()}
          </p>
        </Show>
      </DialogContent>
    </Dialog>
  );
}
