import {
  ChevronRight,
  File,
  FileOutput,
  Folder,
  FolderOpen,
} from "lucide-react";
import {
  type DragEvent,
  type KeyboardEvent,
  type PointerEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { Badge } from "#lib/components/ui/badge.tsx";
import { ConfirmDialog } from "#lib/components/ui/confirm-dialog.tsx";
import * as Menu from "#lib/components/ui/menu.tsx";
import * as Tree from "#lib/components/ui/tree.tsx";
import {
  changeProjectNode,
  uploadProjectFiles,
} from "#lib/projects/files.functions.ts";
import {
  useProject,
  useWorkspace,
  useWorkspaceState,
} from "#lib/projects/workspace-context.ts";
import {
  pdfPathOf,
  previewBuildOf,
  type ProjectWorkspaceState,
  type WorkspaceNode,
} from "#lib/projects/workspace-state.ts";
import { requestErrorMessage } from "#lib/request-error.ts";
import { hasSourcePreview } from "#lib/source-files.ts";

import styles from "./project-files-panel.module.css";

type TreeNode = WorkspaceNode & { children: TreeNode[] };

/** Changes the project's files, and says in the status bar how that went. */
async function changeFiles(
  workspace: ProjectWorkspaceState,
  change: () => Promise<unknown>,
  done = "",
) {
  try {
    await change();
    await workspace.refresh();
    workspace.update({ statusText: done });
    return true;
  } catch (cause) {
    workspace.update({
      statusText: requestErrorMessage(cause, "Could not change files"),
    });
    return false;
  }
}

async function moveNode(
  workspace: ProjectWorkspaceState,
  nodeId: string,
  target: { name: string } | { parentId: string | null },
) {
  const { projectId } = workspace;
  const moved = await changeFiles(workspace, () =>
    changeProjectNode({
      data: { projectId, action: "move", nodeId, ...target },
    }),
  );
  const node = workspace.node(nodeId);
  if (moved && node) workspace.renamePanelTitle(nodeId, node.path);
}

function deleteNode(
  workspace: ProjectWorkspaceState,
  { id: nodeId }: WorkspaceNode,
) {
  const { projectId } = workspace;
  return changeFiles(workspace, () =>
    changeProjectNode({ data: { projectId, action: "delete", nodeId } }),
  );
}

function duplicateNode(workspace: ProjectWorkspaceState, node: WorkspaceNode) {
  const [, stem = node.name, extension = ""] =
    /^(.+)(\.[^.]+)$/.exec(node.name) ?? [];
  return changeFiles(workspace, async () =>
    changeProjectNode({
      data: {
        projectId: workspace.projectId,
        action: "create",
        name: `${stem}-copy${extension}`,
        parentId: node.parentId,
        content: await workspace.loadText(node),
      },
    }),
  );
}

function copyText(text: string) {
  void navigator.clipboard.writeText(text).catch(() => {});
}

function treeOf(nodes: readonly WorkspaceNode[]) {
  const byId = new Map<string, TreeNode>(
    nodes.map((node) => [node.id, { ...node, children: [] }]),
  );
  const roots: TreeNode[] = [];
  const inOrder = [...byId.values()].toSorted(
    (a, b) =>
      Number(b.kind === "folder") - Number(a.kind === "folder") ||
      a.name.localeCompare(b.name),
  );
  for (const node of inOrder)
    (byId.get(node.parentId ?? "")?.children ?? roots).push(node);
  return roots;
}

function folderIdAt(x: number, y: number) {
  for (const element of document.elementsFromPoint(x, y)) {
    const folder = element.closest<HTMLElement>("[data-folder-id]");
    if (folder?.dataset.folderId) return folder.dataset.folderId;
  }
  return null;
}

const hasFiles = ({ dataTransfer }: DragEvent) =>
  dataTransfer.types.includes("Files");

/** What the rows of the tree share. */
interface FileTree {
  canWrite: boolean;
  collapsed: ReadonlySet<string>;
  dropFolderId: string | null;
  renamingId: string | null;
  cutId: string | null;
  rename: (nodeId: string | null) => void;
  cut: (nodeId: string) => void;
  move: (nodeId: string, parentId: string | null) => Promise<void>;
  upload: (parentId: string | null) => void;
  confirmDelete: (node: WorkspaceNode) => void;
}

export function ProjectFilesPanel() {
  const workspace = useWorkspace();
  const { projectId } = workspace;
  const nodes = useProject((project) => project.nodes);
  const canWrite = useProject((project) => project.canWrite);
  const outputPath = useProject((project) =>
    previewBuildOf(project) ? pdfPathOf(project) : null,
  );
  const roots = useMemo(() => treeOf(nodes), [nodes]);

  const [renamingId, rename] = useState<string | null>(null);
  const [cutId, cut] = useState<string | null>(null);
  const [dropFolderId, setDropFolderId] = useState<string | null>(null);
  const [pendingDelete, confirmDelete] = useState<WorkspaceNode | null>(null);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const uploadInput = useRef<HTMLInputElement>(null);
  const uploadParentId = useRef<string | null>(null);

  function expand(folderId: string | null) {
    setCollapsed((folders) => {
      const next = new Set(folders);
      next.delete(folderId ?? "");
      return next;
    });
  }

  async function uploadFiles(files: FileList, parentId: string | null) {
    const form = new FormData();
    form.set("projectId", projectId);
    if (parentId) form.set("parentId", parentId);
    for (const file of files) form.append("files", file);
    const uploaded = await changeFiles(
      workspace,
      () => uploadProjectFiles({ data: form }),
      "Upload complete",
    );
    if (uploaded) expand(parentId);
  }

  const tree: FileTree = {
    canWrite,
    collapsed,
    dropFolderId,
    renamingId,
    cutId,
    rename,
    cut,
    confirmDelete,
    async move(nodeId, parentId) {
      cut(null);
      await moveNode(workspace, nodeId, { parentId });
      expand(parentId);
    },
    upload(parentId) {
      uploadParentId.current = parentId;
      uploadInput.current?.click();
    },
  };

  /** Moves the pressed file or folder to the folder it is dropped on. */
  function startMove(event: PointerEvent<HTMLElement>) {
    if (event.button !== 0 || !canWrite || !(event.target instanceof Element))
      return;
    const row = event.target.closest<HTMLElement>("[data-node-id]");
    const nodeId = row?.dataset.nodeId;
    if (!nodeId) return;

    const { clientX: startX, clientY: startY } = event;
    const drag = new AbortController();
    const options = { capture: true, signal: drag.signal };
    const finish = () => {
      drag.abort();
      setDropFolderId(null);
    };
    const targetAt = (x: number, y: number) => {
      const folderId = folderIdAt(x, y);
      return folderId === nodeId ? null : folderId;
    };
    window.addEventListener(
      "pointermove",
      ({ clientX, clientY }) => setDropFolderId(targetAt(clientX, clientY)),
      options,
    );
    window.addEventListener(
      "pointerup",
      ({ clientX, clientY }) => {
        finish();
        const hasMoved = Math.hypot(clientX - startX, clientY - startY) >= 4;
        const folderId = hasMoved && targetAt(clientX, clientY);
        if (folderId) void tree.move(nodeId, folderId);
      },
      options,
    );
    window.addEventListener("pointercancel", finish, options);
    window.addEventListener(
      "keydown",
      ({ key }) => {
        if (key === "Escape") finish();
      },
      options,
    );
  }

  function onKeyDown(event: KeyboardEvent) {
    if (renamingId) return;
    const node = workspace.node(workspace.state.fileSelection[0] ?? "");
    if (!node) return;
    const command = event.metaKey || event.ctrlKey;
    const key = event.key.toLowerCase();
    if (command && event.altKey && event.code === "KeyC") copyText(node.path);
    else if (!canWrite) return;
    else if (key === "f2") rename(node.id);
    else if (key === "delete" || (command && key === "backspace"))
      confirmDelete(node);
    else if (command && key === "d" && node.kind === "text")
      void duplicateNode(workspace, node);
    else return;
    event.preventDefault();
  }

  return (
    <>
      <div
        className={styles.root}
        role="region"
        aria-label="Project files"
        onKeyDown={onKeyDown}
        onPointerDown={startMove}
        onDragOver={(event) => {
          if (!hasFiles(event)) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = canWrite ? "copy" : "none";
          if (canWrite)
            setDropFolderId(folderIdAt(event.clientX, event.clientY));
        }}
        onDragLeave={({ currentTarget, relatedTarget }) => {
          if (
            !(relatedTarget instanceof Node) ||
            !currentTarget.contains(relatedTarget)
          )
            setDropFolderId(null);
        }}
        onDrop={(event) => {
          if (!hasFiles(event)) return;
          event.preventDefault();
          setDropFolderId(null);
          const { files } = event.dataTransfer;
          if (canWrite && files.length)
            void uploadFiles(files, folderIdAt(event.clientX, event.clientY));
        }}
      >
        <input
          ref={uploadInput}
          type="file"
          multiple
          className={styles.hiddenInput}
          onChange={async ({ currentTarget: input }) => {
            if (!input.files?.length) return;
            await uploadFiles(input.files, uploadParentId.current);
            input.value = "";
          }}
        />

        <div className={styles.scroll}>
          <Tree.Root
            aria-label="Project files"
            expanded={nodes.flatMap(({ id, kind }) =>
              kind === "folder" && !collapsed.has(id) ? [id] : [],
            )}
            onExpandedChange={(expanded) =>
              setCollapsed(
                new Set(
                  nodes.flatMap(({ id, kind }) =>
                    kind === "folder" && !expanded.includes(id) ? [id] : [],
                  ),
                ),
              )
            }
          >
            {roots.map((node) => (
              <FileItem key={node.id} node={node} tree={tree} />
            ))}
            {outputPath && (
              <Tree.Item value={`output:${outputPath}`} branch={false}>
                <Tree.Label
                  className={styles.row}
                  onClick={() => workspace.openOutput(outputPath)}
                  onDoubleClick={() => workspace.openOutput(outputPath, true)}
                  onPointerDown={(event) =>
                    workspace.dragOutput(
                      outputPath,
                      event.nativeEvent,
                      event.currentTarget,
                    )
                  }
                >
                  <FileOutput className={styles.icon} aria-hidden="true" />
                  <span className={styles.name}>{outputPath}</span>
                  <Badge variant="secondary" size="sm">
                    output
                  </Badge>
                </Tree.Label>
              </Tree.Item>
            )}
          </Tree.Root>
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        onOpenChange={(open) => {
          if (!open) confirmDelete(null);
        }}
        title={`Delete ${pendingDelete?.path ?? ""}?`}
        description={`This permanently removes ${pendingDelete?.path ?? "this item"} from the project.`}
        action="Delete"
        onConfirm={() => {
          if (pendingDelete) void deleteNode(workspace, pendingDelete);
        }}
      />
    </>
  );
}

function FileItem({ node, tree }: { node: TreeNode; tree: FileTree }) {
  const workspace = useWorkspace();
  const selected = useWorkspaceState(({ fileSelection }) =>
    fileSelection.includes(node.id),
  );
  const unsaved = useWorkspaceState((state) => state.unsaved.has(node.id));
  const isFolder = node.kind === "folder";
  const isRenaming = tree.renamingId === node.id;
  const FolderIcon = tree.collapsed.has(node.id) ? Folder : FolderOpen;

  return (
    <Menu.Root>
      <Menu.ContextTrigger className={styles.contextTrigger}>
        <Tree.Item value={node.id} branch={isFolder}>
          <Tree.Label
            data-node-id={node.id}
            data-folder-id={isFolder ? node.id : undefined}
            data-selected={selected ? "" : undefined}
            data-drop-target={tree.dropFolderId === node.id ? "" : undefined}
            className={styles.row}
            onClick={({ shiftKey, metaKey, ctrlKey }) => {
              workspace.update({ fileSelection: [node.id] });
              if (!isFolder && !shiftKey && !metaKey && !ctrlKey)
                workspace.openFile(node.id);
            }}
            onDoubleClick={() => workspace.openFile(node.id, true)}
            onPointerDown={(event) =>
              workspace.dragFile(node, event.nativeEvent, event.currentTarget)
            }
          >
            {isFolder ? (
              <>
                <Tree.Indicator className={styles.indicator}>
                  <ChevronRight aria-hidden="true" />
                </Tree.Indicator>
                <FolderIcon className={styles.icon} aria-hidden="true" />
              </>
            ) : (
              <>
                <span className={styles.spacer} />
                <File className={styles.icon} aria-hidden="true" />
              </>
            )}
            {isRenaming ? (
              <RenameInput node={node} onDone={() => tree.rename(null)} />
            ) : (
              <>
                <span className={styles.name}>{node.name}</span>
                {unsaved && (
                  <span
                    className={styles.dirtyDot}
                    title="Unsaved changes"
                    aria-hidden="true"
                  />
                )}
              </>
            )}
          </Tree.Label>

          {isFolder && (
            <Tree.Group className={styles.group}>
              {node.children.map((child) => (
                <FileItem key={child.id} node={child} tree={tree} />
              ))}
            </Tree.Group>
          )}
        </Tree.Item>
      </Menu.ContextTrigger>
      <FileMenu node={node} tree={tree} />
    </Menu.Root>
  );
}

function RenameInput({
  node,
  onDone,
}: {
  node: WorkspaceNode;
  onDone: () => void;
}) {
  const workspace = useWorkspace();
  const input = useRef<HTMLInputElement>(null);
  const finished = useRef(false);

  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);

  function finish(save: boolean) {
    // Removing the focused field also blurs it.
    if (finished.current) return;
    finished.current = true;
    const name = input.current?.value.trim();
    onDone();
    if (save && name && name !== node.name)
      void moveNode(workspace, node.id, { name });
  }

  return (
    <input
      ref={input}
      type="text"
      aria-label={`Rename ${node.name}`}
      defaultValue={node.name}
      className={styles.renameInput}
      onClick={(event) => event.stopPropagation()}
      onPointerDown={(event) => event.stopPropagation()}
      onBlur={() => finish(true)}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Enter") finish(true);
        if (event.key === "Escape") finish(false);
      }}
    />
  );
}

function FileMenu({ node, tree }: { node: WorkspaceNode; tree: FileTree }) {
  const workspace = useWorkspace();
  const isFolder = node.kind === "folder";
  const { canWrite, cutId } = tree;
  const parentId = isFolder ? node.id : node.parentId;
  const create = (kind: "text" | "folder") =>
    workspace.update({ createEntryRequest: { kind } });

  return (
    <Menu.Content finalFocus={tree.renamingId === node.id ? "none" : "trigger"}>
      <div className={styles.menuHeader}>{node.name}</div>
      <Menu.Separator />
      {!isFolder && (
        <>
          <Menu.Item
            value="open"
            onSelect={() => workspace.openFile(node.id, true)}
          >
            Open
          </Menu.Item>
          {hasSourcePreview(node.path) && (
            <Menu.Item
              value="preview"
              onSelect={() => workspace.previewSource(node.id)}
            >
              Preview source
            </Menu.Item>
          )}
        </>
      )}
      {canWrite && (
        <>
          <Menu.Item value="new-file" onSelect={() => create("text")}>
            New file…
          </Menu.Item>
          <Menu.Item value="new-folder" onSelect={() => create("folder")}>
            New folder…
          </Menu.Item>
          <Menu.Item value="upload" onSelect={() => tree.upload(parentId)}>
            Upload files…
          </Menu.Item>
          <Menu.Separator />
          {node.kind === "text" && (
            <Menu.Item
              value="duplicate"
              onSelect={() => void duplicateNode(workspace, node)}
            >
              Duplicate
            </Menu.Item>
          )}
        </>
      )}
      <Menu.Item value="copy-path" onSelect={() => copyText(node.path)}>
        Copy path
      </Menu.Item>
      <Menu.Item value="copy-name" onSelect={() => copyText(node.name)}>
        Copy name
      </Menu.Item>
      {!isFolder && (
        <Menu.Item
          value="download"
          onSelect={() => {
            window.open(
              `/api/sources/${workspace.projectId}/${node.id}`,
              "_blank",
            );
          }}
        >
          Download
        </Menu.Item>
      )}
      {canWrite && (
        <>
          <Menu.Separator />
          <Menu.Item value="cut" onSelect={() => tree.cut(node.id)}>
            Cut
          </Menu.Item>
          {cutId && cutId !== node.id && (
            <Menu.Item
              value="paste"
              onSelect={() => void tree.move(cutId, parentId)}
            >
              Paste
            </Menu.Item>
          )}
          <Menu.Item value="rename" onSelect={() => tree.rename(node.id)}>
            Rename…
          </Menu.Item>
          <Menu.Item
            value="delete"
            variant="destructive"
            onSelect={() => tree.confirmDelete(node)}
          >
            Delete
          </Menu.Item>
        </>
      )}
    </Menu.Content>
  );
}
