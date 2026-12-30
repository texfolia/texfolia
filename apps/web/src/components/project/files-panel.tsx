import {
  type DragEvent,
  type KeyboardEvent,
  type PointerEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { ConfirmDialog } from "#components/confirm-dialog.tsx";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "#components/ui/context-menu.tsx";
import {
  FileIcon,
  FolderIcon,
  Tree,
  TreeGroup,
  TreeItem,
  TreeItemLabel,
} from "#components/ui/tree.tsx";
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
  outputPathsOf,
  outputUrlOf,
  type ProjectWorkspaceState,
  type WorkspaceNode,
} from "#lib/projects/workspace-state.ts";
import { requestErrorMessage } from "#lib/request-error.ts";
import { hasSourcePreview } from "#lib/source-files.ts";

/** The rows that hold the project's own files, and what its builds made. */
const rootId = "root:";
const outputsId = "outputs:";

const rowClass =
  "data-drop-target:bg-accent data-drop-target:inset-ring-ring data-drop-target:inset-ring";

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

/** The folder at a point. The project's root is null, and outside is undefined. */
function folderIdAt(x: number, y: number) {
  for (const element of document.elementsFromPoint(x, y)) {
    const folder = element.closest<HTMLElement>("[data-folder-id]");
    if (folder) return folder.dataset.folderId || null;
  }
}

const hasFiles = ({ dataTransfer }: DragEvent) =>
  dataTransfer.types.includes("Files");

/** What the rows of the tree share. */
interface FileTree {
  canWrite: boolean;
  collapsed: ReadonlySet<string>;
  dropFolderId: string | null | undefined;
  renamingId: string | null;
  cutId: string | null;
  rename: (nodeId: string | null) => void;
  cut: (nodeId: string) => void;
  move: (nodeId: string, parentId: string | null) => Promise<void>;
  create: (kind: "text" | "folder", parentId: string | null) => void;
  upload: (parentId: string | null) => void;
  confirmDelete: (node: WorkspaceNode) => void;
}

export function ProjectFilesPanel() {
  const workspace = useWorkspace();
  const { projectId } = workspace;
  const nodes = useProject((project) => project.nodes);
  const canWrite = useProject((project) => project.canWrite);
  const selected = useWorkspaceState((state) => state.fileSelection[0] ?? null);
  const projectName = useProject((project) => project.projectName);
  const project = useProject();
  const outputs = useMemo(() => outputPathsOf(project), [project]);
  const branches = [
    rootId,
    outputsId,
    ...nodes.flatMap(({ id, kind }) => (kind === "folder" ? [id] : [])),
  ];
  const roots = useMemo(() => treeOf(nodes), [nodes]);

  const [renamingId, rename] = useState<string | null>(null);
  const [cutId, cut] = useState<string | null>(null);
  const [dropFolderId, setDropFolderId] = useState<string | null>();
  const [pendingDelete, confirmDelete] = useState<WorkspaceNode | null>(null);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const uploadInput = useRef<HTMLInputElement>(null);
  const uploadParentId = useRef<string | null>(null);

  function expand(folderId: string | null) {
    setCollapsed((folders) => {
      const next = new Set(folders);
      next.delete(folderId ?? rootId);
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
    create(kind, parentId) {
      expand(parentId);
      workspace.update({ createEntryRequest: { kind, parentId } });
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
      setDropFolderId(undefined);
    };
    const targetAt = (x: number, y: number) => {
      const folderId = folderIdAt(x, y);
      const stays =
        folderId === nodeId || folderId === workspace.node(nodeId)?.parentId;
      return stays ? undefined : folderId;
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
        const folderId = targetAt(clientX, clientY);
        if (hasMoved && folderId !== undefined)
          void tree.move(nodeId, folderId);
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
        className="bg-background flex h-full min-h-0 flex-col"
        role="region"
        aria-label="Project files"
        data-folder-id=""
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
            setDropFolderId(undefined);
        }}
        onDrop={(event) => {
          if (!hasFiles(event)) return;
          event.preventDefault();
          setDropFolderId(undefined);
          const { files } = event.dataTransfer;
          if (canWrite && files.length)
            void uploadFiles(
              files,
              folderIdAt(event.clientX, event.clientY) ?? null,
            );
        }}
      >
        <input
          ref={uploadInput}
          type="file"
          multiple
          className="hidden"
          onChange={async ({ currentTarget: input }) => {
            if (!input.files?.length) return;
            await uploadFiles(input.files, uploadParentId.current);
            input.value = "";
          }}
        />

        <div
          className="data-drop-target:bg-accent min-h-0 flex-1 overflow-y-auto overscroll-none"
          data-drop-target={dropFolderId === null ? "" : undefined}
        >
          <Tree
            aria-label="Project files"
            value={selected}
            onValueChange={(value) =>
              workspace.update({ fileSelection: value ? [value] : [] })
            }
            expanded={branches.filter((id) => !collapsed.has(id))}
            onExpandedChange={(expanded) =>
              setCollapsed(
                new Set(branches.filter((id) => !expanded.includes(id))),
              )
            }
          >
            <ContextMenu>
              <ContextMenuTrigger className="block">
                <TreeItem value={rootId} branch>
                  <TreeItemLabel className={rowClass}>
                    <FolderIcon open={!collapsed.has(rootId)} />
                    <span className="min-w-0 flex-1 truncate">
                      {projectName}
                    </span>
                  </TreeItemLabel>
                  <TreeGroup>
                    {roots.map((node) => (
                      <FileItem key={node.id} node={node} tree={tree} />
                    ))}
                    {outputs.length > 0 && (
                      <Outputs
                        paths={outputs}
                        collapsed={collapsed.has(outputsId)}
                      />
                    )}
                  </TreeGroup>
                </TreeItem>
              </ContextMenuTrigger>
              <RootMenu tree={tree} />
            </ContextMenu>
          </Tree>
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
  const unsaved = useWorkspaceState((state) => state.unsaved.has(node.id));
  const isFolder = node.kind === "folder";
  const isRenaming = tree.renamingId === node.id;
  return (
    <ContextMenu>
      <ContextMenuTrigger className="block">
        <TreeItem
          value={node.id}
          branch={isFolder}
          data-folder-id={isFolder ? node.id : undefined}
        >
          <TreeItemLabel
            data-node-id={node.id}
            data-drop-target={tree.dropFolderId === node.id ? "" : undefined}
            className={rowClass}
            onClick={({ shiftKey, metaKey, ctrlKey }) => {
              if (!isFolder && !shiftKey && !metaKey && !ctrlKey)
                workspace.openFile(node.id);
            }}
            onDoubleClick={() => workspace.openFile(node.id, true)}
            onPointerDown={(event) =>
              workspace.dragFile(node, event.nativeEvent, event.currentTarget)
            }
          >
            {isFolder ? (
              <FolderIcon open={!tree.collapsed.has(node.id)} />
            ) : (
              <FileIcon name={node.name} />
            )}
            {isRenaming ? (
              <RenameInput node={node} onDone={() => tree.rename(null)} />
            ) : (
              <>
                <span className="min-w-0 flex-1 truncate">{node.name}</span>
                {unsaved && (
                  <span
                    className="bg-primary size-1.5 shrink-0 rounded-full"
                    title="Unsaved changes"
                    aria-hidden="true"
                  />
                )}
              </>
            )}
          </TreeItemLabel>

          {isFolder && (
            <TreeGroup>
              {node.children.map((child) => (
                <FileItem key={child.id} node={child} tree={tree} />
              ))}
            </TreeGroup>
          )}
        </TreeItem>
      </ContextMenuTrigger>
      <FileMenu node={node} tree={tree} />
    </ContextMenu>
  );
}

/** What the last build made. It is read only, so it stays out of the way. */
function Outputs({
  paths,
  collapsed,
}: {
  paths: string[];
  collapsed: boolean;
}) {
  return (
    <TreeItem value={outputsId} branch>
      <TreeItemLabel className={rowClass}>
        <FolderIcon open={!collapsed} />
        <span className="min-w-0 flex-1 truncate">output</span>
      </TreeItemLabel>
      <TreeGroup>
        {paths.map((path) => (
          <OutputItem key={path} path={path} />
        ))}
      </TreeGroup>
    </TreeItem>
  );
}

function OutputItem({ path }: { path: string }) {
  const workspace = useWorkspace();
  const id = `output:${path}`;
  const url = useProject((project) => outputUrlOf(project, path));
  const open = (keep: boolean) => workspace.openOutput(path, keep);
  return (
    <ContextMenu>
      <ContextMenuTrigger className="block">
        <TreeItem value={id} branch={false}>
          <TreeItemLabel
            className={rowClass}
            title={path}
            onClick={() => open(false)}
            onDoubleClick={() => open(true)}
            onPointerDown={(event) =>
              workspace.dragOutput(path, event.nativeEvent, event.currentTarget)
            }
          >
            <FileIcon name={path} />
            <span className="min-w-0 flex-1 truncate">{path}</span>
          </TreeItemLabel>
        </TreeItem>
      </ContextMenuTrigger>
      <ContextMenuContent>
        <ContextMenuItem value="open" onSelect={() => open(true)}>
          Open
        </ContextMenuItem>
        <ContextMenuItem value="copy-path" onSelect={() => copyText(path)}>
          Copy path
        </ContextMenuItem>
        <ContextMenuItem
          value="download"
          render={<a href={url} download={path.split("/").at(-1)} />}
        >
          Download
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}

function RootMenu({ tree }: { tree: FileTree }) {
  const { projectId } = useWorkspace();
  const { canWrite, cutId } = tree;
  return (
    <ContextMenuContent>
      {canWrite && (
        <>
          <ContextMenuItem
            value="new-file"
            onSelect={() => tree.create("text", null)}
          >
            New file…
          </ContextMenuItem>
          <ContextMenuItem
            value="new-folder"
            onSelect={() => tree.create("folder", null)}
          >
            New folder…
          </ContextMenuItem>
          <ContextMenuItem value="upload" onSelect={() => tree.upload(null)}>
            Upload files…
          </ContextMenuItem>
          {cutId && (
            <ContextMenuItem
              value="paste"
              onSelect={() => void tree.move(cutId, null)}
            >
              Paste
            </ContextMenuItem>
          )}
          <ContextMenuSeparator />
        </>
      )}
      <ContextMenuItem
        value="download"
        render={<a href={`/api/export/${projectId}`} download />}
      >
        Download ZIP
      </ContextMenuItem>
    </ContextMenuContent>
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
      className="border-ring bg-background h-5 min-w-0 flex-1 rounded-sm border px-1 text-[0.8125rem] outline-none"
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

  return (
    <ContextMenuContent
      finalFocus={tree.renamingId === node.id ? "none" : "trigger"}
    >
      <div className="text-muted-foreground truncate px-2 py-1.5 text-xs">
        {node.name}
      </div>
      <ContextMenuSeparator />
      {!isFolder && (
        <>
          <ContextMenuItem
            value="open"
            onSelect={() => workspace.openFile(node.id, true)}
          >
            Open
          </ContextMenuItem>
          {hasSourcePreview(node.path) && (
            <ContextMenuItem
              value="preview"
              onSelect={() => workspace.previewSource(node.id)}
            >
              Preview source
            </ContextMenuItem>
          )}
        </>
      )}
      {canWrite && (
        <>
          <ContextMenuItem
            value="new-file"
            onSelect={() => tree.create("text", parentId)}
          >
            New file…
          </ContextMenuItem>
          <ContextMenuItem
            value="new-folder"
            onSelect={() => tree.create("folder", parentId)}
          >
            New folder…
          </ContextMenuItem>
          <ContextMenuItem
            value="upload"
            onSelect={() => tree.upload(parentId)}
          >
            Upload files…
          </ContextMenuItem>
          <ContextMenuSeparator />
          {node.kind === "text" && (
            <ContextMenuItem
              value="duplicate"
              onSelect={() => void duplicateNode(workspace, node)}
            >
              Duplicate
            </ContextMenuItem>
          )}
        </>
      )}
      <ContextMenuItem value="copy-path" onSelect={() => copyText(node.path)}>
        Copy path
      </ContextMenuItem>
      <ContextMenuItem value="copy-name" onSelect={() => copyText(node.name)}>
        Copy name
      </ContextMenuItem>
      {!isFolder && (
        <ContextMenuItem
          value="download"
          render={
            <a
              href={`/api/sources/${workspace.projectId}/${node.id}`}
              download={node.name}
            />
          }
        >
          Download
        </ContextMenuItem>
      )}
      {canWrite && (
        <>
          <ContextMenuSeparator />
          <ContextMenuItem value="cut" onSelect={() => tree.cut(node.id)}>
            Cut
          </ContextMenuItem>
          {cutId && cutId !== node.id && (
            <ContextMenuItem
              value="paste"
              onSelect={() => void tree.move(cutId, parentId)}
            >
              Paste
            </ContextMenuItem>
          )}
          <ContextMenuItem value="rename" onSelect={() => tree.rename(node.id)}>
            Rename…
          </ContextMenuItem>
          <ContextMenuItem
            value="delete"
            variant="destructive"
            onSelect={() => tree.confirmDelete(node)}
          >
            Delete
          </ContextMenuItem>
        </>
      )}
    </ContextMenuContent>
  );
}
