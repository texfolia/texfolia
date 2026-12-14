import { File, Folder, FolderOpen } from "@lucide/solid";
import type { JSX } from "@solidjs/web";
import { CONFIG_FILENAME } from "@texfolia/latex";
import {
  bindDrag,
  bindDragPreview,
  createUndoStack,
  dragThreshold,
} from "@ui-sdk/core";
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
  createEffect,
  createMemo,
  createSignal,
  For,
  onCleanup,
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
import {
  ProjectFilesSelection,
  ProjectFilesSelectionItem,
  ProjectFilesSelectionLasso,
} from "#/features/projects/project-files-selection";
import { useProject } from "#/features/projects/project-provider";
import { copyName, isWithin } from "#/features/projects/tree-actions";
import { uploadProjectFiles } from "#/features/projects/upload";
import { encodeSource, hasSourcePreview } from "#/lib/storage";
import { downloadFile, fetchSource } from "#/lib/storage/browser";

// Tree values of compile outputs, which sit beside the sources.
const outputPrefix = "out:";
// Tree values of the rows that show where a drag will drop.
const previewPrefix = "drop-preview:";
const draftId = "draft";
const treeScope = "project-tree";

const rowClass =
  "rounded-none data-cut:opacity-50 data-moving:opacity-50 data-selected:bg-accent has-[[data-lassoed]]:bg-accent";
// The part of a row the lasso measures, filling the row past its indent.
const rowBoxClass =
  "flex min-w-0 flex-1 items-center gap-2 self-stretch [&>svg]:text-muted-foreground";
const iconClass = "size-4 shrink-0";
const inputClass =
  "bg-background border-ring aria-invalid:border-destructive h-6 min-w-0 flex-1 border px-1 text-sm outline-none select-text";

type Draft = { parentId: string; kind: "text" | "folder" };
type Clipboard = { mode: "cut" | "copy"; nodeIds: string[] };
/** One node moved between folders, which undo moves back. */
type Move = { nodeId: string; name: string; from: string; to: string };
/** What a move would break, for the dialog that asks first. */
type MoveWarning = { label: string; risks: string[] };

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
  isCut: (id: string) => boolean;
  isMoving: (id: string) => boolean;
  dropTarget: () => string | undefined;
  focus: (node: ProjectNode) => void;
  drag: (node: ProjectNode, event: PointerEvent, el: HTMLElement) => void;
};

const TreeContext = createContext<TreeContextValue>();

function useTree() {
  const value = useContext(TreeContext);
  if (!value) throw new Error("useTree must be used inside ProjectFilesPanel.");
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
          data-drop-target={
            tree.dropTarget() === props.node.id ? "" : undefined
          }
          class="data-drop-target:bg-accent/40"
          onFocus={() => tree.focus(props.node)}
        >
          <TreeItemLabel
            class={rowClass}
            data-cut={tree.isCut(props.node.id) ? "" : undefined}
            data-moving={tree.isMoving(props.node.id) ? "" : undefined}
            onPointerDown={(event) =>
              tree.drag(props.node, event, event.currentTarget)
            }
          >
            {(state) => (
              <ProjectFilesSelectionItem
                value={props.node.id}
                class={rowBoxClass}
              >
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
                  <span class="truncate">{props.label}</span>
                </Show>
                <InlineNameInput
                  value={props.node.id}
                  class={inputClass}
                  aria-label={`Rename ${props.label}`}
                  aria-invalid={tree.editError() ? "true" : undefined}
                />
              </ProjectFilesSelectionItem>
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

// Where a dragged node lands if it's dropped now, among the target folder's
// sorted rows.
function DropPreviewTreeItem(props: { node: ProjectNode }) {
  return (
    <TreeItem value={props.node.id} disabled aria-hidden="true">
      <TreeItemLabel
        class={`${rowClass} border-ring bg-accent/60 border border-dashed`}
      >
        <span class={rowBoxClass}>
          <Show
            when={props.node.kind === "folder"}
            fallback={<File class={iconClass} aria-hidden="true" />}
          >
            <Folder class={iconClass} aria-hidden="true" />
          </Show>
          <span class="truncate">{props.node.name}</span>
        </span>
      </TreeItemLabel>
    </TreeItem>
  );
}

function ProjectTreeItems(props: { entries: TreeEntry[] }) {
  return (
    <For each={props.entries} keyed={(entry) => entry.node.id}>
      {(entry) => (
        <Show
          when={!entry().node.id.startsWith(previewPrefix)}
          fallback={<DropPreviewTreeItem node={entry().node} />}
        >
          <ProjectTreeItem node={entry().node} label={entry().node.name}>
            <Show when={entry().children}>
              {(children) => <ProjectTreeItems entries={children()} />}
            </Show>
          </ProjectTreeItem>
        </Show>
      )}
    </For>
  );
}

export function ProjectFilesPanel() {
  const project = useProject();
  const menu = createMenuController<ProjectNode>();
  const picker = createFileInputController();
  const confirmDelete = createConfirm<{ label: string }>();
  const confirmMove = createConfirm<MoveWarning>();
  // Each entry is every move made so far, one batch per drop or paste.
  const history = createUndoStack<readonly (readonly Move[])[]>([]);
  let applied: readonly (readonly Move[])[] = [];
  const [historyVersion, setHistoryVersion] = createSignal(0);
  const [draft, setDraft] = createSignal<Draft>();
  const [editing, setEditing] = createSignal<string | null>(null);
  const [editError, setEditError] = createSignal("");
  const [clipboard, setClipboard] = createSignal<Clipboard>();
  const { fileSelection: picked, setFileSelection: setPicked } = project;
  const [moving, setMoving] = createSignal<ReadonlySet<string>>(new Set());
  const [dropTarget, setDropTarget] = createSignal<string>();
  let surface: HTMLElement | undefined;
  let stopMove: (() => void) | undefined;
  onCleanup(() => stopMove?.());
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
  createEffect(project.activePanelId, (id) => {
    const node = id ? nodesById().get(id) : undefined;
    setPicked(id && (node || id.startsWith(outputPrefix)) ? [id] : []);
    if (!node) return;
    const parents = new Set<string>();
    let parent = node.parentId;
    while (parent && !parents.has(parent)) {
      parents.add(parent);
      parent = nodesById().get(parent)?.parentId ?? null;
    }
    setCollapsed(
      (current) => new Set([...current].filter((id) => !parents.has(id))),
    );
  });
  const entries = createMemo(() => {
    const id = root()?.id;
    if (!id) return [];
    // While a drag is over a folder, its moving nodes also show there.
    const parentId = dropTarget();
    const byId = nodesById();
    const previews = parentId
      ? [...moving()].flatMap((movingId) => {
          const node = byId.get(movingId);
          return node && node.parentId !== parentId
            ? [{ ...node, id: `${previewPrefix}${node.id}`, parentId }]
            : [];
        })
      : [];
    return buildTree([...nodes(), ...previews], id);
  });
  // The stack isn't reactive, so these follow a version bumped on each step.
  const canUndo = createMemo(() => historyVersion() >= 0 && history.canUndo());
  const canRedo = createMemo(() => historyVersion() >= 0 && history.canRedo());
  const configId = createMemo(
    () =>
      nodes().find(
        (node) => node.parentId === root()?.id && node.name === CONFIG_FILENAME,
      )?.id,
  );
  const canPaste = createMemo(() =>
    Boolean(clipboard()?.nodeIds.some((id) => nodesById().has(id))),
  );
  const cutIds = createMemo(() => {
    const clip = clipboard();
    return new Set(clip?.mode === "cut" ? clip.nodeIds : []);
  });
  // Selected ids that still exist, so deleted and moved-away nodes drop out.
  const selected = createMemo(() =>
    picked().filter((id) => nodesById().has(id)),
  );
  const folderIds = createMemo(() =>
    nodes()
      .filter((node) => node.kind === "folder")
      .map((node) => node.id),
  );
  // A closed folder opens while a drag is over it, to show where it drops.
  const expanded = createMemo(() =>
    folderIds().filter((id) => !collapsed().has(id) || id === dropTarget()),
  );

  // An action on a selected node acts on the whole selection, leaving out
  // nodes already inside a selected folder.
  function targets(node: ProjectNode): ProjectNode[] {
    const ids = selected();
    if (ids.length < 2 || !ids.includes(node.id)) return [node];
    const byId = nodesById();
    return ids
      .filter(
        (id) => !ids.some((other) => other !== id && isWithin(byId, id, other)),
      )
      .flatMap((id) => byId.get(id) ?? []);
  }

  // Only project nodes below the root can be selected: not the root, the
  // compile outputs or a draft.
  function isSelectable(id: string) {
    return id !== root()?.id && nodesById().has(id);
  }

  function canMoveInto(ids: string[], parentId: string) {
    const byId = nodesById();
    return (
      byId.get(parentId)?.kind === "folder" &&
      ids.every((id) => !isWithin(byId, parentId, id)) &&
      ids.some((id) => byId.get(id)?.parentId !== parentId)
    );
  }

  // The folder a drag at this point drops into: the folder row under the
  // pointer, the folder holding the file row under it, or the project root.
  function dropFolderAt(x: number, y: number, ids: string[]) {
    const hit = surface?.ownerDocument.elementFromPoint(x, y);
    if (!hit || !surface?.contains(hit)) return undefined;
    const node = nodesById().get(droppedOn(hit) ?? "") ?? root();
    if (!node) return undefined;
    const parentId = folderFor(node);
    return canMoveInto(ids, parentId) ? parentId : undefined;
  }

  // Why moving these nodes could break the project: the main document, or
  // a folder holding it, and texfolia.toml, which only works at the top.
  function moveRisks(sources: ProjectNode[]) {
    const byId = nodesById();
    const main = project.mainFile();
    const config = configId();
    const risks: string[] = [];
    for (const node of sources) {
      if (main && isWithin(byId, main.id, node.id))
        risks.push(
          main.id === node.id
            ? `${node.name} is the project's main document. Builds compile it from ${main.path}, so they can fail until you choose the main document again in project settings.`
            : `${node.name} holds the project's main document, ${main.path}. Builds can fail until you choose the main document again in project settings.`,
        );
      if (config && isWithin(byId, config, node.id))
        risks.push(
          `${CONFIG_FILENAME} only applies at the top of the project. Anywhere else, its compile, spelling and formatting settings stop applying.`,
        );
    }
    return risks;
  }

  async function confirmRisks(sources: ProjectNode[]) {
    const risks = moveRisks(sources);
    if (!risks.length) return true;
    const [first] = sources;
    const label =
      sources.length === 1 && first ? first.name : `${sources.length} items`;
    return confirmMove({ label, risks });
  }

  // Checks a batch can go to its targets, or back, before any of it moves.
  function checkMoves(moves: readonly Move[], back: boolean) {
    const byId = nodesById();
    for (const move of moves) {
      const node = byId.get(move.nodeId);
      const parentId = back ? move.from : move.to;
      if (!node || !byId.has(parentId))
        throw new Error(`${move.name} or its folder no longer exists.`);
      if (isWithin(byId, parentId, move.nodeId))
        throw new Error(`Can't move ${move.name} inside itself.`);
      const clash = siblingNames(parentId, move.nodeId).some(
        (name) => name.toLowerCase() === move.name.toLowerCase(),
      );
      if (clash)
        throw new Error(`There's already a file or folder named ${move.name}.`);
    }
  }

  async function applyMoves(moves: readonly Move[], back: boolean) {
    checkMoves(moves, back);
    for (const move of moves)
      await changeFile({
        type: "rename",
        projectId: project.id,
        nodeId: move.nodeId,
        parentId: back ? move.from : move.to,
        name: move.name,
      });
  }

  function setHistory(next: readonly (readonly Move[])[]) {
    applied = next;
    setHistoryVersion((version) => version + 1);
  }

  /** Moves nodes into a folder, asking first when that could break the build, and records it for undo. */
  async function moveInto(ids: string[], parentId: string) {
    const byId = nodesById();
    const sources = ids
      .flatMap((id) => byId.get(id) ?? [])
      .filter((node) => node.parentId !== null && node.parentId !== parentId);
    if (!sources.length) return;
    const moves = sources.map((node) => ({
      nodeId: node.id,
      name: node.name,
      from: node.parentId!,
      to: parentId,
    }));
    checkMoves(moves, false);
    if (!(await confirmRisks(sources))) return;
    await applyMoves(moves, false);
    const next = [...applied, moves];
    history.record(next);
    setHistory(next);
  }

  async function undoMove() {
    const moves = applied.at(-1);
    const previous = history.undo();
    if (!moves || !previous) return;
    setHistory(previous);
    try {
      await applyMoves(moves, true);
    } catch (cause) {
      setHistory(history.redo() ?? [...previous, moves]);
      throw cause;
    }
  }

  async function redoMove() {
    const next = history.redo();
    const moves = next?.at(-1);
    if (!next || !moves) return;
    setHistory(next);
    const sources = moves.flatMap((move) => nodesById().get(move.nodeId) ?? []);
    try {
      if (!(await confirmRisks(sources))) {
        setHistory(history.undo() ?? next.slice(0, -1));
        return;
      }
      await applyMoves(moves, false);
    } catch (cause) {
      setHistory(history.undo() ?? next.slice(0, -1));
      throw cause;
    }
  }

  // Dragging rows onto a folder moves them there, with the rest of the
  // selection when the row is selected. A file row also drags into the dock,
  // which ignores a drop over the tree.
  function startMove(node: ProjectNode, event: PointerEvent, el: HTMLElement) {
    if (!node.parentId || !project.state.canWrite) return;
    const ids = targets(node)
      .filter((target) => target.parentId)
      .map((target) => target.id);
    let target: string | undefined;
    // A file's copy follows the pointer through the dock's drag; a folder
    // brings its own.
    let copy: ReturnType<typeof bindDragPreview> | undefined;
    stopMove?.();
    const release = bindDrag(el, event, {
      threshold: dragThreshold,
      cancelOnEscape: true,
      onStart: () => {
        setMoving(new Set(ids));
        if (node.kind === "folder")
          copy = bindDragPreview(el, { x: event.clientX, y: event.clientY });
      },
      onMove: ({ x, y }) => {
        copy?.move(x, y);
        target = dropFolderAt(x, y, ids);
        setDropTarget(target);
      },
      onEnd: (_event, canceled) => {
        copy?.remove();
        copy = undefined;
        stopMove = undefined;
        setMoving(new Set<string>());
        setDropTarget(undefined);
        const parentId = target;
        if (canceled || !parentId) return;
        setCollapsed((current) => {
          const next = new Set(current);
          next.delete(parentId);
          return next;
        });
        void run(() => moveInto(ids, parentId));
      },
    });
    stopMove = () => {
      release();
      copy?.remove();
    };
  }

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
        if (created.kind === "text") project.openFile(created.id, true);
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
    if (!clip) return;
    const sources = clip.nodeIds.flatMap((id) => nodesById().get(id) ?? []);
    if (!sources.length) return;
    const parentId = folderFor(node);
    for (const source of sources)
      if (isWithin(nodesById(), parentId, source.id))
        throw new Error(`Can't paste ${source.name} inside itself.`);
    if (clip.mode === "copy") {
      for (const source of sources) await copyInto(source, parentId);
      return;
    }
    setClipboard(undefined);
    await moveInto(
      sources.map((source) => source.id),
      parentId,
    );
  }

  async function remove(node: ProjectNode) {
    const doomed = targets(node).filter((target) => target.parentId);
    const [first] = doomed;
    if (!first) return;
    const label =
      doomed.length === 1
        ? (paths().get(first.id) ?? first.name)
        : `${doomed.length} items`;
    if (!(await confirmDelete({ label }))) return;
    await run(async () => {
      for (const target of doomed)
        await changeFile({
          type: "delete",
          projectId: project.id,
          nodeId: target.id,
        });
    });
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
        if (node.kind !== "folder") project.openFile(node.id, true);
        return;
      case "preview":
        if (node.kind !== "folder") project.previewSource(node.id);
        return;
      case "copy":
        setClipboard({
          mode: "copy",
          nodeIds: targets(node).map((target) => target.id),
        });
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
      case "undo":
        return canUndo() ? run(undoMove) : undefined;
      case "redo":
        return canRedo() ? run(redoMove) : undefined;
      case "new-file":
        return newEntry("text", node);
      case "new-folder":
        return newEntry("folder", node);
      case "upload":
        pickerParentId = folderFor(node);
        picker.open();
        return;
      case "cut": {
        const nodeIds = targets(node)
          .filter((target) => target.parentId)
          .map((target) => target.id);
        if (nodeIds.length) setClipboard({ mode: "cut", nodeIds });
        return;
      }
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
        return remove(node);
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
  // Undo and redo don't need a focused row, only focus in the tree.
  const historyShortcut = {
    scope: treeScope,
    allowInInput: false,
    when: () => editing() === null && project.state.canWrite,
  } as const;
  useShortcut(
    projectShortcuts.undo,
    () => {
      if (canUndo()) void run(undoMove);
    },
    historyShortcut,
  );
  useShortcut(
    projectShortcuts.redo,
    () => {
      if (canRedo()) void run(redoMove);
    },
    historyShortcut,
  );

  return (
    <TreeContext
      value={{
        menu,
        draft,
        editing,
        editError,
        isCut: (id) => cutIds().has(id),
        isMoving: (id) => moving().has(id),
        dropTarget,
        focus: setFocused,
        drag: (node, event, el) => {
          if (event.button !== 0 || editing() === node.id) return;
          startMove(node, event, el);
          if (node.kind !== "folder") project.dragFile(node.id, event, el);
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
          <FileInputDropzone class="data-dragging:bg-muted flex min-h-0 flex-1 flex-col items-stretch gap-0 overflow-y-auto rounded-none border-0 p-0 text-start">
            <ProjectFilesSelection
              ref={(el: HTMLElement) => (surface = el)}
              class="shrink-0 grow overflow-hidden"
              value={selected()}
              onValueChange={(value) => setPicked(value)}
              selectable={isSelectable}
            >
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
                  mode="multiple"
                  value={picked().filter(
                    (id) => id.startsWith(outputPrefix) || isSelectable(id),
                  )}
                  onValueChange={(value) =>
                    setPicked(value.filter((id) => isSelectable(id)))
                  }
                  onHighlight={(value, { event }) => {
                    if (
                      event instanceof KeyboardEvent &&
                      !event.shiftKey &&
                      !event.metaKey &&
                      !event.ctrlKey
                    )
                      setPicked(isSelectable(value) ? [value] : []);
                  }}
                  expanded={expanded()}
                  onExpandedChange={setExpanded}
                  onFocusIn={() => shortcuts.setScope(treeScope, true)}
                  onFocusOut={(event) => {
                    if (
                      !event.currentTarget.contains(event.relatedTarget as Node)
                    )
                      shortcuts.setScope(treeScope, false);
                  }}
                  onAction={(value, { event }) => {
                    // Shift and Ctrl or Command clicks select, without opening.
                    if (
                      (event instanceof MouseEvent ||
                        event instanceof KeyboardEvent) &&
                      (event.shiftKey || event.metaKey || event.ctrlKey)
                    )
                      return;
                    const keep =
                      event instanceof KeyboardEvent ||
                      (event instanceof MouseEvent && event.detail >= 2);
                    if (value.startsWith(outputPrefix)) {
                      setPicked([value]);
                      project.openOutput(
                        value.slice(outputPrefix.length),
                        keep,
                      );
                      return;
                    }
                    const node = nodesById().get(value);
                    if (node && node.kind !== "folder") {
                      setPicked([node.id]);
                      project.openFile(node.id, keep);
                    }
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
              <ProjectFilesSelectionLasso class="border-ring bg-ring/10 pointer-events-none absolute border" />
            </ProjectFilesSelection>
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
        canUndo={canUndo()}
        canRedo={canRedo()}
        canPreview={(node) => hasSourcePreview(paths().get(node.id) ?? "")}
        onAction={handleAction}
      />

      <AlertDialog controller={confirmMove.controller}>
        <AlertDialogBackdrop />
        <AlertDialogContent<MoveWarning>>
          {(state) => (
            <>
              <AlertDialogTitle>Move {state.payload?.label}?</AlertDialogTitle>
              <AlertDialogDescription>
                <For each={state.payload?.risks ?? []}>
                  {(risk) => <span class="block">{risk}</span>}
                </For>
              </AlertDialogDescription>
              <div class="flex justify-end gap-2">
                <AlertDialogClose>Cancel</AlertDialogClose>
                <AlertDialogClose data-variant="solid" value="confirm">
                  Move anyway
                </AlertDialogClose>
              </div>
            </>
          )}
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog controller={confirmDelete.controller}>
        <AlertDialogBackdrop />
        <AlertDialogContent<{ label: string }>>
          {(state) => (
            <>
              <AlertDialogTitle>
                Delete {state.payload?.label}?
              </AlertDialogTitle>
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
