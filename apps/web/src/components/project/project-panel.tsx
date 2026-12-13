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
import {
  createFileInputController,
  FileInput,
  FileInputDropzone,
  relativePath,
} from "@ui-sdk/solid/file-input";
import { Input } from "@ui-sdk/solid/input";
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

import {
  type ProjectContextAction,
  ProjectContextMenu,
} from "#/components/project/project-context-menu";
import { useWorkspace } from "#/components/project/workspace-context";
import { changeFile } from "#/features/projects/files";
import { projectNodePaths, type ProjectNode } from "#/features/projects/paths";
import { uploadProjectFiles } from "#/features/projects/upload";
import { hasSourcePreview } from "#/lib/storage";

// Tree values of compile outputs, which sit beside the sources.
const outputPrefix = "output:";

type FileAction =
  | { type: "text" | "folder"; parentId: string }
  | { type: "rename" | "delete"; node: ProjectNode };

type TreeEntry = {
  node: ProjectNode;
  children?: TreeEntry[];
};

function buildTree(nodes: ProjectNode[], rootId: string): TreeEntry[] {
  const byParent = new Map<string, ProjectNode[]>();
  for (const node of nodes) {
    if (node.parentId === null) continue;
    const list = byParent.get(node.parentId) ?? [];
    list.push(node);
    byParent.set(node.parentId, list);
  }
  const toEntries = (parentId: string): TreeEntry[] =>
    [...(byParent.get(parentId) ?? [])]
      .sort((a, b) => {
        if (a.kind === "folder" && b.kind !== "folder") return -1;
        if (a.kind !== "folder" && b.kind === "folder") return 1;
        return a.name.localeCompare(b.name);
      })
      .map((node) =>
        node.kind === "folder"
          ? { node, children: toEntries(node.id) }
          : { node },
      );
  return toEntries(rootId);
}

function nodeIdAt(target: EventTarget | null | undefined) {
  return target instanceof Element
    ? target.closest<HTMLElement>("[data-node-id]")?.dataset.nodeId
    : undefined;
}

function FileTreeItems(props: { entries: TreeEntry[] }) {
  return (
    <For each={props.entries}>
      {(entry) => (
        <TreeItem value={entry.node.id} branch={entry.node.kind === "folder"}>
          <TreeItemLabel data-node-id={entry.node.id}>
            <Show when={entry.node.kind === "folder"}>
              <TreeItemIndicator />
            </Show>
            <span>{entry.node.name}</span>
          </TreeItemLabel>
          <Show when={entry.children}>
            {(children) => (
              <TreeGroup>
                <FileTreeItems entries={children()} />
              </TreeGroup>
            )}
          </Show>
        </TreeItem>
      )}
    </For>
  );
}

export function ProjectPanel() {
  const ws = useWorkspace();
  const picker = createFileInputController();
  const [action, setAction] = createSignal<FileAction>();
  const [contextNodeId, setContextNodeId] = createSignal<string>();
  const [pending, setPending] = createSignal(false);
  const [error, setError] = createSignal("");
  let pickerParentId: string | undefined;

  const paths = createMemo(() => projectNodePaths(ws.nodes()));
  const nodesById = createMemo(
    () => new Map(ws.nodes().map((node) => [node.id, node])),
  );
  const root = createMemo(() =>
    ws.nodes().find((node) => node.parentId === null),
  );
  const tree = createMemo(() => {
    const id = root()?.id;
    return id ? buildTree(ws.nodes(), id) : [];
  });
  const folders = createMemo(() =>
    ws
      .nodes()
      .filter((node) => node.kind === "folder")
      .map(({ id }) => ({ value: id, label: paths().get(id) ?? "/" }))
      .sort((a, b) => a.label.localeCompare(b.label)),
  );
  const contextNode = createMemo(() => {
    const id = contextNodeId();
    return (id ? nodesById().get(id) : undefined) ?? root();
  });
  const defaultExpanded = () =>
    ws
      .nodes()
      .filter((node) => node.kind === "folder")
      .map((node) => node.id);

  function folderFor(node: ProjectNode) {
    return node.kind === "folder" ? node.id : (node.parentId ?? node.id);
  }

  function begin(next: FileAction) {
    setError("");
    setAction(next);
  }

  function handleAction(value: ProjectContextAction, node: ProjectNode) {
    if (value === "open" && node.kind !== "folder") {
      ws.openFile(node.id);
      return;
    }
    if (value === "preview" && node.kind !== "folder") {
      ws.previewSource(node.id);
      return;
    }
    if (!ws.canWrite()) return;
    switch (value) {
      case "new-file":
        begin({ type: "text", parentId: folderFor(node) });
        break;
      case "new-folder":
        begin({ type: "folder", parentId: folderFor(node) });
        break;
      case "upload":
        pickerParentId = folderFor(node);
        picker.open();
        break;
      case "rename":
      case "delete":
        begin({ type: value, node });
    }
  }

  async function upload(files: File[], parentId: string | undefined) {
    const projectId = ws.project.id;
    const targetParentId = parentId ?? root()?.id;
    if (!targetParentId || files.length === 0 || !ws.canWrite()) return;
    setPending(true);
    try {
      await uploadProjectFiles({
        nodes: ws.nodes(),
        targetParentId,
        dropped: files.map((file) => ({
          file,
          path: (relativePath(file) || file.name).split("/").filter(Boolean),
        })),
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
    } finally {
      try {
        await ws.refreshFiles();
      } finally {
        setPending(false);
      }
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
    <>
      <ProjectContextMenu
        class="block h-full min-h-0"
        target={contextNode()}
        label={
          contextNode() === root()
            ? ws.project.name
            : (contextNode()?.name ?? "")
        }
        isRoot={contextNode() === root()}
        canWrite={ws.canWrite()}
        canPreview={hasSourcePreview(
          paths().get(contextNode()?.id ?? "") ?? "",
        )}
        onAction={handleAction}
        ref={(element) =>
          // Capture runs before the trigger's own listener, so the menu opens on the clicked row.
          element.addEventListener(
            "contextmenu",
            (event) => setContextNodeId(nodeIdAt(event.target)),
            true,
          )
        }
      >
        <FileInput
          class="h-full"
          multiple
          controller={picker}
          value={[]}
          disabled={!ws.canWrite() || pending()}
          onValueChange={(_, details) => {
            const dropNode = nodesById().get(
              nodeIdAt(details.event?.target) ?? "",
            );
            const parentId =
              details.reason === "picker"
                ? pickerParentId
                : dropNode && folderFor(dropNode);
            pickerParentId = undefined;
            void upload(details.added, parentId).catch((cause: unknown) =>
              setError(
                cause instanceof Error ? cause.message : "Upload failed.",
              ),
            );
          }}
        >
          <FileInputDropzone class="data-dragging:bg-muted h-full min-h-0 overflow-y-auto">
            <Tree
              aria-label="Project files"
              value={ws.selected() ?? null}
              defaultExpanded={defaultExpanded()}
              onValueChange={(value) => {
                if (typeof value !== "string") return;
                if (value.startsWith(outputPrefix)) {
                  ws.openOutput(value.slice(outputPrefix.length));
                  return;
                }
                const node = nodesById().get(value);
                if (node && node.kind !== "folder") ws.openFile(node.id);
              }}
            >
              <Show when={root()}>
                {(rootNode) => (
                  <TreeItem value={rootNode().id} branch>
                    <TreeItemLabel data-node-id={rootNode().id}>
                      <TreeItemIndicator />
                      <span>{ws.project.name}</span>
                    </TreeItemLabel>
                    <TreeGroup>
                      <FileTreeItems entries={tree()} />
                      <For each={ws.preview.build()?.artifacts?.files ?? []}>
                        {(file) => (
                          <TreeItem value={`${outputPrefix}${file.path}`}>
                            <TreeItemLabel>
                              <span>{file.path}</span>
                              <span class="text-muted-foreground ml-2 text-xs">
                                output
                              </span>
                            </TreeItemLabel>
                          </TreeItem>
                        )}
                      </For>
                    </TreeGroup>
                  </TreeItem>
                )}
              </Show>
            </Tree>
            <Show when={!action() && error()}>
              <p role="alert" class="text-destructive px-2 py-1 text-xs">
                {error()}
              </p>
            </Show>
          </FileInputDropzone>
        </FileInput>
      </ProjectContextMenu>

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
                          ? operation.parentId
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
    </>
  );
}
