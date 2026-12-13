import { Button } from "@ui-sdk/solid/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@ui-sdk/solid/dialog";
import { Field, FieldLabel } from "@ui-sdk/solid/field";
import { Input } from "@ui-sdk/solid/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/solid/select";
import { createMemo, createSignal, For, Show } from "solid-js";

import { changeFile } from "#/lib/projects/files";
import { projectNodePaths, type ProjectNode } from "#/lib/projects/paths";
import { uploadProjectFiles } from "#/lib/projects/upload";

type FileAction =
  | { type: "text" | "folder" | "upload" }
  | { type: "rename" | "delete"; node: ProjectNode };

export function ProjectFiles(props: {
  projectId: string;
  nodes: ProjectNode[];
  canWrite: boolean;
  selected: string | undefined;
  onOpen: (id: string) => void;
  onRefresh: () => Promise<void>;
}) {
  const [action, setAction] = createSignal<FileAction>();
  const [pending, setPending] = createSignal(false);
  const [error, setError] = createSignal("");
  const paths = createMemo(() => projectNodePaths(props.nodes));
  const entries = createMemo(() =>
    props.nodes
      .filter((node) => node.parentId !== null)
      .sort((a, b) =>
        (paths().get(a.id) ?? "").localeCompare(paths().get(b.id) ?? ""),
      ),
  );
  const folders = createMemo(() =>
    props.nodes
      .filter((node) => node.kind === "folder")
      .map(({ id }) => ({ value: id, label: paths().get(id) ?? "/" }))
      .sort((a, b) => a.label.localeCompare(b.label)),
  );

  function begin(next: FileAction) {
    setError("");
    setAction(next);
  }

  async function submit(operation: FileAction, form: HTMLFormElement) {
    if (pending()) return;
    const fields = new FormData(form);
    const parentId = String(fields.get("parentId") ?? "");
    const name = String(fields.get("name") ?? "");
    const projectId = props.projectId;
    let openId: string | undefined;
    setPending(true);
    setError("");
    try {
      switch (operation.type) {
        case "text":
        case "folder": {
          const id = crypto.randomUUID();
          await changeFile({
            type: "create",
            id,
            projectId,
            parentId,
            name,
            kind: operation.type,
          });
          if (operation.type === "text") openId = id;
          break;
        }
        case "rename":
          await changeFile({
            type: "rename",
            projectId,
            nodeId: operation.node.id,
            parentId,
            name,
          });
          break;
        case "delete":
          await changeFile({
            type: "delete",
            projectId,
            nodeId: operation.node.id,
          });
          break;
        case "upload": {
          const files = fields
            .getAll("files")
            .filter(
              (value): value is File =>
                value instanceof File && Boolean(value.name),
            );
          await uploadProjectFiles({
            nodes: props.nodes,
            targetParentId: parentId,
            dropped: files.map((file) => ({ file, path: [file.name] })),
            files: {
              async create(input) {
                const created = await changeFile({
                  ...input,
                  type: "create",
                  projectId,
                  id: crypto.randomUUID(),
                });
                if (!created) throw new Error("File could not be created.");
                return created;
              },
            },
          });
        }
      }
      setAction(undefined);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "File operation failed.",
      );
    } finally {
      try {
        await props.onRefresh();
        if (openId) props.onOpen(openId);
      } finally {
        setPending(false);
      }
    }
  }

  return (
    <>
      <Show when={props.canWrite && folders().length > 0}>
        <div class="flex flex-wrap gap-1">
          <Button class="secondary" onClick={() => begin({ type: "text" })}>
            New file
          </Button>
          <Button class="secondary" onClick={() => begin({ type: "folder" })}>
            New folder
          </Button>
          <Button class="secondary" onClick={() => begin({ type: "upload" })}>
            Upload
          </Button>
        </div>
      </Show>
      <For each={entries()}>
        {(node) => (
          <div class="grid gap-1">
            <Show
              when={node.kind !== "folder"}
              fallback={<span class="break-all">{paths().get(node.id)}/</span>}
            >
              <Button
                class="secondary min-w-0 justify-start text-left break-all"
                aria-current={node.id === props.selected ? "true" : undefined}
                onClick={() => props.onOpen(node.id)}
              >
                {paths().get(node.id)}
              </Button>
            </Show>
            <Show when={props.canWrite}>
              <div class="flex gap-1">
                <Button
                  class="secondary"
                  aria-label={`Move or rename ${paths().get(node.id)}`}
                  onClick={() => begin({ type: "rename", node })}
                >
                  Edit
                </Button>
                <Button
                  class="secondary"
                  aria-label={`Delete ${paths().get(node.id)}`}
                  onClick={() => begin({ type: "delete", node })}
                >
                  Delete
                </Button>
              </div>
            </Show>
          </div>
        )}
      </For>
      <Dialog
        open={Boolean(action())}
        onOpenChange={(open) => {
          if (!open && !pending()) setAction(undefined);
        }}
      >
        <Show when={action()} keyed>
          {(operation) => (
            <DialogContent class="share-dialog border-control rounded-xl border bg-white p-5 shadow-xl">
              <DialogTitle class="text-xl font-semibold">
                {
                  {
                    text: "New file",
                    folder: "New folder",
                    upload: "Upload files",
                    rename: "Move or rename",
                    delete: "Delete from project",
                  }[operation.type]
                }
              </DialogTitle>
              <form
                class="mt-4 grid gap-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  void submit(operation, event.currentTarget);
                }}
              >
                <Show
                  when={operation.type === "delete" && operation}
                  keyed
                  fallback={
                    <>
                      <Select
                        name="parentId"
                        defaultValue={
                          ("node" in operation
                            ? operation.node.parentId
                            : folders()[0]?.value) ?? undefined
                        }
                        items={folders()}
                      >
                        <SelectLabel>Destination folder</SelectLabel>
                        <SelectTrigger class="secondary">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent class="border-border z-50 max-h-52 overflow-auto rounded border bg-white p-1 shadow">
                          <For each={folders()}>
                            {(folder) => (
                              <SelectItem
                                class="data-highlighted:bg-muted cursor-default px-2 py-1"
                                value={folder.value}
                              >
                                {folder.label}
                              </SelectItem>
                            )}
                          </For>
                        </SelectContent>
                      </Select>
                      <Show
                        when={operation.type === "upload"}
                        fallback={
                          <Field name="name" class="grid gap-1">
                            <FieldLabel>Name</FieldLabel>
                            <Input
                              class="border-control rounded border px-2 py-1"
                              defaultValue={
                                "node" in operation ? operation.node.name : ""
                              }
                              required
                            />
                          </Field>
                        }
                      >
                        <Field name="files" class="grid gap-1">
                          <FieldLabel>Files</FieldLabel>
                          <Input type="file" multiple required />
                        </Field>
                      </Show>
                    </>
                  }
                >
                  {(deleting) => (
                    <DialogDescription>
                      Delete {paths().get(deleting.node.id)}
                      {deleting.node.kind === "folder"
                        ? " and its contents"
                        : ""}
                      ?
                    </DialogDescription>
                  )}
                </Show>
                <Show when={error()}>
                  <p role="alert">{error()}</p>
                </Show>
                <div class="flex gap-2">
                  <DialogClose class="secondary" disabled={pending()}>
                    Cancel
                  </DialogClose>
                  <Button class="primary" type="submit" disabled={pending()}>
                    {
                      {
                        text: "Create file",
                        folder: "Create folder",
                        upload: "Upload files",
                        rename: "Save",
                        delete: "Delete",
                      }[operation.type]
                    }
                  </Button>
                </div>
              </form>
            </DialogContent>
          )}
        </Show>
      </Dialog>
    </>
  );
}
