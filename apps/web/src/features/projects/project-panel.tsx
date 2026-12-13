import { File, Folder, FolderOpen } from "@lucide/solid";
import type { JSX } from "@solidjs/web";
import { shortcuts } from "@ui-sdk/core/shortcuts";
import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  createConfirm,
} from "@ui-sdk/solid/alert-dialog";
import {
  createFileInputController,
  FileInput,
  FileInputDropzone,
  relativePath,
} from "@ui-sdk/solid/file-input";
import { createMenuController, MenuContextTrigger } from "@ui-sdk/solid/menu";
import { useShortcut } from "@ui-sdk/solid/shortcuts";
import {
  Tree,
  TreeGroup,
  TreeItem,
  TreeItemIndicator,
  TreeItemLabel,
} from "@ui-sdk/solid/tree";
import {
  createContext,
  createMemo,
  createSignal,
  For,
  Show,
  useContext,
} from "solid-js";
import * as v from "valibot";

import { InlineName, InlineNameInput } from "#/components/inline-name";
import { changeFile } from "#/features/projects/files";
import { nodeNameSchema } from "#/features/projects/path-policy";
import { projectNodePaths, type ProjectNode } from "#/features/projects/paths";
import {
  type ProjectContextAction,
  ProjectContextMenu,
  type ProjectMenuController,
  projectShortcuts,
} from "#/features/projects/project-context-menu";
import { useProject } from "#/features/projects/project-provider";
import { copyName, isWithin } from "#/features/projects/tree-actions";
import { uploadProjectFiles } from "#/features/projects/upload";
import { encodeSource, hasSourcePreview } from "#/lib/storage";
import { downloadFile, fetchSource } from "#/lib/storage/browser";

// Tree values of compile outputs, which sit beside the sources.
const outputPrefix = "output:";
const draftId = "draft";
const treeScope = "project-tree";

const rowClass = "rounded-none data-cut:opacity-50";
const iconClass = "size-4 shrink-0";
const inputClass =
  "bg-background border-ring aria-invalid:border-destructive h-6 min-w-0 flex-1 border px-1 text-sm outline-none select-text";

type Draft = { parentId: string; kind: "text" | "folder" };
type Clipboard = { mode: "cut" | "copy"; nodeId: string };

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

function droppedOn(target: EventTarget | null | undefined) {
  return target instanceof Element
    ? target.closest<HTMLElement>("[data-node-id]")?.dataset.nodeId
    : undefined;
}

function message(cause: unknown, fallback: string) {
  return cause instanceof Error ? cause.message : fallback;
}

type TreeContextValue = {
  menu: ProjectMenuController;
  draft: () => Draft | undefined;
  editing: () => string | null;
  editError: () => string;
  cutId: () => string | undefined;
  focus: (node: ProjectNode) => void;
  drag: (node: ProjectNode, event: PointerEvent, el: HTMLElement) => void;
};

const TreeContext = createContext<TreeContextValue>();

function useTree() {
  const value = useContext(TreeContext);
  if (!value) throw new Error("useTree must be used inside ProjectPanel.");
  return value;
}

function DraftTreeItem(props: { draft: Draft }) {
  const tree = useTree();
  return (
    <TreeItem value={draftId}>
      <TreeItemLabel class={rowClass}>
        <Show
          when={props.draft.kind === "folder"}
          fallback={<File class={iconClass} aria-hidden="true" />}
        >
          <Folder class={iconClass} aria-hidden="true" />
        </Show>
        <InlineNameInput
          value={draftId}
          class={inputClass}
          aria-label={
            props.draft.kind === "folder" ? "New folder name" : "New file name"
          }
          aria-invalid={tree.editError() ? "true" : undefined}
        />
      </TreeItemLabel>
    </TreeItem>
  );
}

function ProjectTreeItem(props: {
  node: ProjectNode;
  label: string;
  children?: JSX.Element;
}) {
  const tree = useTree();
  const branch = () => props.node.kind === "folder";
  return (
    <MenuContextTrigger
      controller={tree.menu}
      payload={props.node}
      render={(trigger) => (
        <TreeItem
          {...trigger}
          value={props.node.id}
          branch={branch()}
          data-node-id={props.node.id}
          onFocus={() => tree.focus(props.node)}
        >
          <TreeItemLabel
            class={rowClass}
            data-cut={tree.cutId() === props.node.id ? "" : undefined}
            onPointerDown={(event) =>
              tree.drag(props.node, event, event.currentTarget)
            }
          >
            {(state) => (
              <>
                <Show
                  when={state.branch}
                  fallback={<File class={iconClass} aria-hidden="true" />}
                >
                  <TreeItemIndicator />
                  <Show
                    when={state.expanded}
                    fallback={<Folder class={iconClass} aria-hidden="true" />}
                  >
                    <FolderOpen class={iconClass} aria-hidden="true" />
                  </Show>
                </Show>
                <Show when={tree.editing() !== props.node.id}>
                  <span>{props.label}</span>
                </Show>
                <InlineNameInput
                  value={props.node.id}
                  class={inputClass}
                  aria-label={`Rename ${props.label}`}
                  aria-invalid={tree.editError() ? "true" : undefined}
                />
              </>
            )}
          </TreeItemLabel>
          <Show when={branch()}>
            <TreeGroup>
              <Show when={tree.draft()?.parentId === props.node.id}>
                <DraftTreeItem draft={tree.draft()!} />
              </Show>
              {props.children}
            </TreeGroup>
          </Show>
        </TreeItem>
      )}
    />
  );
}

function ProjectTreeItems(props: { entries: TreeEntry[] }) {
  return (
    <For each={props.entries} keyed={(entry) => entry.node.id}>
      {(entry) => (
        <ProjectTreeItem node={entry().node} label={entry().node.name}>
          <Show when={entry().children}>
            {(children) => <ProjectTreeItems entries={children()} />}
          </Show>
        </ProjectTreeItem>
      )}
    </For>
  );
}

export function ProjectPanel() {
  const project = useProject();
  const menu = createMenuController<ProjectNode>();
  const picker = createFileInputController();
  const confirmDelete = createConfirm<{ path: string }>();
  const [draft, setDraft] = createSignal<Draft>();
  const [editing, setEditing] = createSignal<string | null>(null);
  const [editError, setEditError] = createSignal("");
  const [clipboard, setClipboard] = createSignal<Clipboard>();
  const [focused, setFocused] = createSignal<ProjectNode>();
  const [error, setError] = createSignal("");
  const [uploading, setUploading] = createSignal(false);
  const [optimistic, setOptimistic] = createSignal<ProjectNode[]>([]);
  // Folders start expanded, so the tree keeps the ones someone closed.
  const [collapsed, setCollapsed] = createSignal<ReadonlySet<string>>(
    new Set(),
  );
  let pickerParentId: string | undefined;

  // Created and renamed nodes show at once, until a refresh brings the saved ones.
  const nodes = createMemo(() => {
    const pending = optimistic();
    if (!pending.length) return project.state.nodes;
    const byId = new Map(pending.map((node) => [node.id, node]));
    const merged = project.state.nodes.map((node) => byId.get(node.id) ?? node);
    const known = new Set(merged.map((node) => node.id));
    return [...merged, ...pending.filter((node) => !known.has(node.id))];
  });
  const paths = createMemo(() => projectNodePaths(nodes()));
  const nodesById = createMemo(
    () => new Map(nodes().map((node) => [node.id, node])),
  );
  const root = createMemo(() => nodes().find((node) => node.parentId === null));
  const entries = createMemo(() => {
    const id = root()?.id;
    return id ? buildTree(nodes(), id) : [];
  });
  const canPaste = createMemo(() => {
    const clip = clipboard();
    return Boolean(clip && nodesById().has(clip.nodeId));
  });
  const folderIds = createMemo(() =>
    nodes()
      .filter((node) => node.kind === "folder")
      .map((node) => node.id),
  );
  const expanded = createMemo(() =>
    folderIds().filter((id) => !collapsed().has(id)),
  );

  function setExpanded(open: string[]) {
    const keep = new Set(open);
    setCollapsed(new Set(folderIds().filter((id) => !keep.has(id))));
  }

  function folderFor(node: ProjectNode) {
    return node.kind === "folder" ? node.id : (node.parentId ?? node.id);
  }

  function siblingNames(parentId: string, except?: string) {
    return nodes()
      .filter((node) => node.parentId === parentId && node.id !== except)
      .map((node) => node.name);
  }

  async function run(task: () => Promise<unknown>) {
    setError("");
    try {
      await task();
    } catch (cause) {
      setError(message(cause, "File operation failed."));
    } finally {
      await project.refreshFiles();
    }
  }

  async function optimistically(
    node: ProjectNode,
    task: () => Promise<unknown>,
  ) {
    setOptimistic((pending) => [
      ...pending.filter((entry) => entry.id !== node.id),
      node,
    ]);
    try {
      await run(task);
    } finally {
      setOptimistic((pending) => pending.filter((entry) => entry !== node));
    }
  }

  function startEdit(id: string) {
    setEditError("");
    setEditing(id);
  }

  function newEntry(kind: Draft["kind"], node: ProjectNode) {
    const parentId = folderFor(node);
    setCollapsed((current) => {
      const next = new Set(current);
      next.delete(parentId);
      return next;
    });
    setDraft({ parentId, kind });
    startEdit(draftId);
  }

  function commitName(id: string, text: string) {
    const name = text.trim();
    const parsed = v.safeParse(nodeNameSchema, name);
    if (!parsed.success) {
      setEditError(parsed.issues[0].message);
      return false;
    }
    const pendingDraft = id === draftId ? draft() : undefined;
    const node = nodesById().get(id);
    const parentId = pendingDraft?.parentId ?? node?.parentId;
    if (!parentId) return false;
    const taken = siblingNames(parentId, node?.id).some(
      (sibling) => sibling.toLowerCase() === name.toLowerCase(),
    );
    if (taken) {
      setEditError(`There's already a file or folder named ${name}.`);
      return false;
    }
    const projectId = project.id;
    if (pendingDraft) {
      const created: ProjectNode = {
        id: crypto.randomUUID(),
        projectId,
        parentId,
        name,
        kind: pendingDraft.kind,
      };
      void optimistically(created, () =>
        changeFile({ type: "create", ...created, parentId }),
      ).then(() => {
        if (created.kind === "text") project.openFile(created.id);
      });
    } else if (node) {
      void optimistically({ ...node, name }, () =>
        changeFile({
          type: "rename",
          projectId,
          nodeId: node.id,
          parentId,
          name,
        }),
      );
    }
    return true;
  }

  function endEdit() {
    if (editing() === draftId) setDraft(undefined);
    setEditing(null);
    setEditError("");
  }

  async function copyNode(
    source: ProjectNode,
    parentId: string,
    name: string,
    nodes: ProjectNode[],
  ) {
    const projectId = project.id;
    const id = crypto.randomUUID();
    if (source.kind === "folder") {
      await changeFile({
        type: "create",
        id,
        projectId,
        parentId,
        name,
        kind: "folder",
      });
      for (const child of nodes.filter((node) => node.parentId === source.id))
        await copyNode(child, id, child.name, nodes);
      return;
    }
    const response = await fetchSource(projectId, source.id, source.name);
    await changeFile({
      type: "create",
      id,
      projectId,
      parentId,
      name,
      kind: source.kind,
      content: encodeSource(new Uint8Array(await response.arrayBuffer())),
    });
  }

  async function copyInto(source: ProjectNode, parentId: string) {
    const snapshot = nodes();
    await project.saveSources();
    const names = siblingNames(parentId);
    const name = names.some(
      (sibling) => sibling.toLowerCase() === source.name.toLowerCase(),
    )
      ? copyName(source.name, names)
      : source.name;
    await copyNode(source, parentId, name, snapshot);
  }

  async function paste(node: ProjectNode) {
    const clip = clipboard();
    const source = clip && nodesById().get(clip.nodeId);
    if (!clip || !source) return;
    const parentId = folderFor(node);
    if (isWithin(nodesById(), parentId, source.id))
      throw new Error(`Can't paste ${source.name} inside itself.`);
    if (clip.mode === "copy") return copyInto(source, parentId);
    setClipboard(undefined);
    if (source.parentId === parentId) return;
    await changeFile({
      type: "rename",
      projectId: project.id,
      nodeId: source.id,
      parentId,
      name: source.name,
    });
  }

  async function remove(node: ProjectNode) {
    const path = paths().get(node.id) ?? node.name;
    if (!(await confirmDelete({ path }))) return;
    await run(() =>
      changeFile({
        type: "delete",
        projectId: project.id,
        nodeId: node.id,
      }),
    );
  }

  async function download(node: ProjectNode) {
    await project.saveSources();
    const response = await fetchSource(project.id, node.id, node.name);
    downloadFile(await response.blob(), node.name);
  }

  function handleAction(
    action: ProjectContextAction,
    node: ProjectNode,
  ): unknown {
    switch (action) {
      case "open":
        if (node.kind !== "folder") project.openFile(node.id);
        return;
      case "preview":
        if (node.kind !== "folder") project.previewSource(node.id);
        return;
      case "copy":
        setClipboard({ mode: "copy", nodeId: node.id });
        return;
      case "copy-path":
        return navigator.clipboard.writeText(paths().get(node.id) ?? "/");
      case "copy-name":
        return navigator.clipboard.writeText(
          node.parentId === null ? project.name : node.name,
        );
      case "download":
        return run(() => download(node));
      case "expand-all":
        setCollapsed(new Set<string>());
        return;
      case "collapse-all":
        setCollapsed(new Set(folderIds()));
        return;
    }
    if (!project.state.canWrite) return;
    switch (action) {
      case "new-file":
        return newEntry("text", node);
      case "new-folder":
        return newEntry("folder", node);
      case "upload":
        pickerParentId = folderFor(node);
        picker.open();
        return;
      case "cut":
        if (node.parentId) setClipboard({ mode: "cut", nodeId: node.id });
        return;
      case "paste":
        return run(() => paste(node));
      case "duplicate":
        if (!node.parentId) return;
        return run(() => copyInto(node, node.parentId!));
      case "gitignore":
        return run(async () => {
          await project.saveSources();
          await changeFile({
            type: "ignore",
            projectId: project.id,
            nodeId: node.id,
          });
        });
      case "rename":
        if (node.parentId) startEdit(node.id);
        return;
      case "delete":
        if (node.parentId) return remove(node);
    }
  }

  async function upload(files: File[], parentId: string | undefined) {
    const projectId = project.id;
    const targetParentId = parentId ?? root()?.id;
    if (!targetParentId || files.length === 0 || !project.state.canWrite)
      return;
    setUploading(true);
    try {
      await run(() =>
        uploadProjectFiles({
          nodes: nodes(),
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
        }),
      );
    } finally {
      setUploading(false);
    }
  }

  const shortcutOptions = {
    scope: treeScope,
    allowInInput: false,
    when: () => Boolean(focused()) && editing() === null,
  } as const;
  const onFocused = (action: keyof typeof projectShortcuts) => () => {
    const node = focused();
    if (node) void handleAction(action, node);
  };
  useShortcut(projectShortcuts.cut, onFocused("cut"), shortcutOptions);
  useShortcut(projectShortcuts.copy, onFocused("copy"), shortcutOptions);
  useShortcut(projectShortcuts.paste, onFocused("paste"), shortcutOptions);
  useShortcut(
    projectShortcuts.duplicate,
    onFocused("duplicate"),
    shortcutOptions,
  );
  useShortcut(
    projectShortcuts["copy-path"],
    onFocused("copy-path"),
    shortcutOptions,
  );
  useShortcut(projectShortcuts.rename, onFocused("rename"), shortcutOptions);
  useShortcut(projectShortcuts.delete, onFocused("delete"), shortcutOptions);

  return (
    <TreeContext
      value={{
        menu,
        draft,
        editing,
        editError,
        cutId: () =>
          clipboard()?.mode === "cut" ? clipboard()?.nodeId : undefined,
        focus: setFocused,
        drag: (node, event, el) => {
          if (node.kind !== "folder" && editing() !== node.id)
            project.dragFile(node.id, event, el);
        },
      }}
    >
      <MenuContextTrigger
        controller={menu}
        payload={root()}
        class="flex h-full min-h-0 flex-col select-none"
      >
        <FileInput
          class="min-h-0 max-w-none flex-1 gap-0"
          multiple
          controller={picker}
          disabled={!project.state.canWrite || uploading()}
          onValueChange={(_, details) => {
            details.cancel();
            const dropNode = nodesById().get(
              droppedOn(details.event?.target) ?? "",
            );
            const parentId =
              details.reason === "picker"
                ? pickerParentId
                : dropNode && folderFor(dropNode);
            pickerParentId = undefined;
            void upload(details.added, parentId);
          }}
        >
          <FileInputDropzone class="data-dragging:bg-muted min-h-0 flex-1 items-stretch gap-0 overflow-y-auto rounded-none border-0 p-0 text-start">
            <InlineName
              editing={editing()}
              onEditingChange={(id) => {
                if (id === null) endEdit();
              }}
              value={(id) => nodesById().get(id)?.name ?? ""}
              commit={commitName}
            >
              <Tree
                aria-label="Project files"
                class="max-w-none gap-0 [&_[data-slot=tree-group]]:mt-0 [&_[data-slot=tree-group]]:gap-0"
                value={project.activePanelId()}
                expanded={expanded()}
                onExpandedChange={setExpanded}
                onFocusIn={() => shortcuts.setScope(treeScope, true)}
                onFocusOut={(event) => {
                  if (
                    !event.currentTarget.contains(event.relatedTarget as Node)
                  )
                    shortcuts.setScope(treeScope, false);
                }}
                onAction={(value) => {
                  if (value.startsWith(outputPrefix)) {
                    project.openOutput(value.slice(outputPrefix.length));
                    return;
                  }
                  const node = nodesById().get(value);
                  if (node && node.kind !== "folder") project.openFile(node.id);
                }}
              >
                <Show when={root()}>
                  {(rootNode) => (
                    <ProjectTreeItem node={rootNode()} label={project.name}>
                      <ProjectTreeItems entries={entries()} />
                      <For
                        each={project.preview.build()?.artifacts?.files ?? []}
                        keyed={(file) => file.path}
                      >
                        {(output) => (
                          <TreeItem value={`${outputPrefix}${output().path}`}>
                            <TreeItemLabel
                              class={rowClass}
                              onPointerDown={(event) =>
                                project.dragOutput(
                                  output().path,
                                  event,
                                  event.currentTarget,
                                )
                              }
                            >
                              <File class={iconClass} aria-hidden="true" />
                              <span>{output().path}</span>
                              <span class="text-muted-foreground text-xs">
                                output
                              </span>
                            </TreeItemLabel>
                          </TreeItem>
                        )}
                      </For>
                    </ProjectTreeItem>
                  )}
                </Show>
              </Tree>
            </InlineName>
            <Show when={editError() || error()}>
              <p role="alert" class="text-destructive px-2 py-1 text-xs">
                {editError() || error()}
              </p>
            </Show>
          </FileInputDropzone>
        </FileInput>
      </MenuContextTrigger>

      <ProjectContextMenu
        controller={menu}
        projectName={project.name}
        canWrite={project.state.canWrite}
        canPaste={canPaste()}
        canPreview={(node) => hasSourcePreview(paths().get(node.id) ?? "")}
        onAction={handleAction}
      />

      <AlertDialog controller={confirmDelete.controller}>
        <AlertDialogBackdrop />
        <AlertDialogContent<{ path: string }>>
          {(state) => (
            <>
              <AlertDialogTitle>Delete {state.payload?.path}?</AlertDialogTitle>
              <AlertDialogDescription>
                It's deleted for everyone working on this project.
              </AlertDialogDescription>
              <div class="flex justify-end gap-2">
                <AlertDialogClose>Cancel</AlertDialogClose>
                <AlertDialogClose data-variant="solid" value="confirm">
                  Delete
                </AlertDialogClose>
              </div>
            </>
          )}
        </AlertDialogContent>
      </AlertDialog>
    </TreeContext>
  );
}
