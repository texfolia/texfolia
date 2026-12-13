import { Button } from "@ui-sdk/solid/button";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@ui-sdk/solid/dialog";
import { Field, FieldLabel } from "@ui-sdk/solid/field";
import { Input } from "@ui-sdk/solid/input";
import {
  createMenuController,
  Menu,
  MenuContent,
  MenuContextTrigger,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuSeparator,
} from "@ui-sdk/solid/menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/solid/select";
import {
  Tree,
  TreeGroup,
  TreeItem,
  TreeItemIndicator,
  TreeItemLabel,
} from "@ui-sdk/solid/tree";
import { createMemo, createSignal, For, Show } from "solid-js";

import { useWorkspace } from "#/components/project/workspace-context";
import { changeFile } from "#/features/projects/files";
import { projectNodePaths, type ProjectNode } from "#/features/projects/paths";
import { uploadProjectFiles } from "#/features/projects/upload";
import { hasSourcePreview } from "#/lib/storage";

type FileAction =
  | { type: "text" | "folder" | "upload"; parentId?: string }
  | { type: "rename" | "delete"; node: ProjectNode };

type TreeEntry = {
  node: ProjectNode;
  children?: TreeEntry[];
};

function buildTree(nodes: ProjectNode[]): TreeEntry[] {
  const root = nodes.find((node) => node.parentId === null);
  const byParent = new Map<string | null, ProjectNode[]>();
  for (const node of nodes) {
    if (node.parentId === null) continue;
    const list = byParent.get(node.parentId) ?? [];
    list.push(node);
    byParent.set(node.parentId, list);
  }
  const sortNodes = (list: ProjectNode[]) =>
    [...list].sort((a, b) => {
      if (a.kind === "folder" && b.kind !== "folder") return -1;
      if (a.kind !== "folder" && b.kind === "folder") return 1;
      return a.name.localeCompare(b.name);
    });
  const toEntries = (parentId: string | null): TreeEntry[] =>
    sortNodes(byParent.get(parentId) ?? []).map((node) =>
      node.kind === "folder"
        ? { node, children: toEntries(node.id) }
        : { node },
    );
  return root ? toEntries(root.id) : [];
}

function FileTreeItems(props: {
  entries: TreeEntry[];
  menu: ReturnType<typeof createMenuController<ProjectNode>>;
}) {
  return (
    <For each={props.entries}>
      {(entry) => (
        <TreeItem value={entry.node.id} branch={entry.node.kind === "folder"}>
          <MenuContextTrigger
            controller={props.menu}
            payload={entry.node}
            render={(triggerProps) => (
              <TreeItemLabel {...triggerProps}>
                <Show when={entry.node.kind === "folder"}>
                  <TreeItemIndicator />
                </Show>
                <span>{entry.node.name}</span>
              </TreeItemLabel>
            )}
          />
          <Show when={entry.children}>
            {(children) => (
              <TreeGroup>
                <FileTreeItems entries={children()} menu={props.menu} />
              </TreeGroup>
            )}
          </Show>
        </TreeItem>
      )}
    </For>
  );
}

export function FilesPanel() {
  const ws = useWorkspace();
  const menu = createMenuController<ProjectNode>();
  const [action, setAction] = createSignal<FileAction>();
  const [pending, setPending] = createSignal(false);
  const [error, setError] = createSignal("");

  const paths = createMemo(() => projectNodePaths(ws.nodes()));
  const nodesById = createMemo(
    () => new Map(ws.nodes().map((node) => [node.id, node])),
  );
  const tree = createMemo(() => buildTree(ws.nodes()));
  const folders = createMemo(() =>
    ws
      .nodes()
      .filter((node) => node.kind === "folder")
      .map(({ id }) => ({ value: id, label: paths().get(id) ?? "/" }))
      .sort((a, b) => a.label.localeCompare(b.label)),
  );
  const defaultExpanded = () =>
    ws
      .nodes()
      .filter((node) => node.kind === "folder" && node.parentId !== null)
      .map((node) => node.id);

  function begin(next: FileAction) {
    setError("");
    setAction(next);
  }

  function handleMenuAction(value: string) {
    const node = menu.getPayload();
    if (!node) return;
    if (value === "open" && node.kind !== "folder") {
      ws.openFile(node.id);
      return;
    }
    if (value === "preview" && node.kind !== "folder") {
      ws.previewSource(node.id);
      return;
    }
    if (!ws.canWrite()) return;
    if (value === "new-file") {
      begin({
        type: "text",
        parentId:
          node.kind === "folder" ? node.id : (node.parentId ?? undefined),
      });
    } else if (value === "new-folder") {
      begin({
        type: "folder",
        parentId:
          node.kind === "folder" ? node.id : (node.parentId ?? undefined),
      });
    } else if (value === "upload") {
      begin({
        type: "upload",
        parentId:
          node.kind === "folder" ? node.id : (node.parentId ?? undefined),
      });
    } else if (value === "rename") {
      begin({ type: "rename", node });
    } else if (value === "delete") {
      begin({ type: "delete", node });
    }
  }

  async function submit(operation: FileAction, form: HTMLFormElement) {
    if (pending()) return;
    const fields = new FormData(form);
    const parentId = String(fields.get("parentId") ?? "");
    const name = String(fields.get("name") ?? "");
    const projectId = ws.project.id;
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
            nodes: ws.nodes(),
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
        await ws.refreshFiles();
        if (openId) ws.openFile(openId);
      } finally {
        setPending(false);
      }
    }
  }

  return (
    <div class="flex flex-col gap-3">
      <Show when={ws.canWrite() && folders().length > 0}>
        <div class="flex flex-wrap gap-1">
          <Button onClick={() => begin({ type: "text" })}>New file</Button>
          <Button onClick={() => begin({ type: "folder" })}>New folder</Button>
          <Button onClick={() => begin({ type: "upload" })}>Upload</Button>
        </div>
      </Show>

      <Tree
        aria-label="Project files"
        value={ws.selected() ?? null}
        defaultExpanded={defaultExpanded()}
        onValueChange={(value) => {
          if (typeof value !== "string") return;
          const node = nodesById().get(value);
          if (node && node.kind !== "folder") ws.openFile(node.id);
        }}
      >
        <FileTreeItems entries={tree()} menu={menu} />
      </Tree>

      <Menu controller={menu} onAction={handleMenuAction}>
        <MenuContent<ProjectNode>>
          {(state) => (
            <Show when={state.payload}>
              {(node) => (
                <>
                  <MenuGroup>
                    <MenuGroupLabel>{node().name}</MenuGroupLabel>
                    <Show when={node().kind !== "folder"}>
                      <MenuItem value="open">Open</MenuItem>
                      <Show
                        when={hasSourcePreview(paths().get(node().id) ?? "")}
                      >
                        <MenuItem value="preview">Preview source</MenuItem>
                      </Show>
                    </Show>
                    <Show when={ws.canWrite()}>
                      <MenuItem value="new-file">New file</MenuItem>
                      <MenuItem value="new-folder">New folder</MenuItem>
                      <MenuItem value="upload">Upload files</MenuItem>
                    </Show>
                  </MenuGroup>
                  <Show when={ws.canWrite()}>
                    <MenuSeparator />
                    <MenuItem value="rename">Move or rename</MenuItem>
                    <MenuItem value="delete">Delete</MenuItem>
                  </Show>
                </>
              )}
            </Show>
          )}
        </MenuContent>
      </Menu>

      <Show when={ws.preview.build()?.artifacts?.files.length}>
        <details class="border-border border-t pt-2">
          <summary>Build outputs</summary>
          <ul class="mt-2 grid gap-1">
            <For each={ws.preview.build()?.artifacts?.files}>
              {(file) => (
                <li>
                  <Button
                    class="max-w-full justify-start text-left break-all"
                    onClick={() => ws.openOutput(file.path)}
                  >
                    {file.path}
                  </Button>
                </li>
              )}
            </For>
          </ul>
        </details>
      </Show>

      <Dialog
        open={Boolean(action())}
        onOpenChange={(open) => {
          if (!open && !pending()) setAction(undefined);
        }}
      >
        <DialogBackdrop />
        <Show when={action()} keyed>
          {(operation) => (
            <DialogContent>
              <DialogTitle>
                {
                  {
                    text: "New file",
                    folder: "New folder",
                    upload: "Upload files",
                    rename: "Move or rename",
                    delete: "Delete file",
                  }[operation.type]
                }
              </DialogTitle>
              <Show when={operation.type === "delete"}>
                <DialogDescription>
                  Delete{" "}
                  {operation.type === "delete"
                    ? (paths().get(operation.node.id) ?? operation.node.name)
                    : ""}
                  ?
                </DialogDescription>
              </Show>
              <form
                class="grid gap-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  void submit(operation, event.currentTarget);
                }}
              >
                <Show when={operation.type !== "delete"}>
                  <Select
                    name="parentId"
                    defaultValue={
                      operation.type === "rename"
                        ? (operation.node.parentId ?? folders()[0]?.value)
                        : "parentId" in operation
                          ? (operation.parentId ?? folders()[0]?.value)
                          : folders()[0]?.value
                    }
                  >
                    <SelectLabel>Folder</SelectLabel>
                    <SelectTrigger>
                      <SelectValue placeholder="Choose a folder" />
                    </SelectTrigger>
                    <SelectContent>
                      <For each={folders()}>
                        {(folder) => (
                          <SelectItem value={folder.value}>
                            {folder.label}
                          </SelectItem>
                        )}
                      </For>
                    </SelectContent>
                  </Select>
                </Show>
                <Show
                  when={
                    operation.type === "text" ||
                    operation.type === "folder" ||
                    operation.type === "rename"
                  }
                >
                  <Field>
                    <FieldLabel>Name</FieldLabel>
                    <Input
                      name="name"
                      defaultValue={
                        operation.type === "rename" ? operation.node.name : ""
                      }
                      required
                    />
                  </Field>
                </Show>
                <Show when={operation.type === "upload"}>
                  <Field>
                    <FieldLabel>Files</FieldLabel>
                    <Input name="files" type="file" multiple required />
                  </Field>
                </Show>
                <Show when={error()}>
                  <p role="alert">{error()}</p>
                </Show>
                <div class="flex gap-2">
                  <Button
                    data-variant="solid"
                    type="submit"
                    disabled={pending()}
                  >
                    {
                      {
                        text: "Create file",
                        folder: "Create folder",
                        upload: "Upload",
                        rename: "Save",
                        delete: "Delete",
                      }[operation.type]
                    }
                  </Button>
                  <DialogClose disabled={pending()}>Cancel</DialogClose>
                </div>
              </form>
            </DialogContent>
          )}
        </Show>
      </Dialog>
    </div>
  );
}
