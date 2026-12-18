import { relativePath } from "@ui-sdk/solid/file-input";
import { createMemo, createSignal } from "solid-js";
import * as v from "valibot";

import { changeFile } from "~/data/projects/files";
import { encodeSource } from "~/lib/storage";
import { downloadFile, fetchSource } from "~/lib/storage/browser";
import type { ProjectContextValue } from "~/providers/project-provider";

import { createFileMoves } from "./file-moves";
import { nodeNameSchema } from "./path-policy";
import { type ProjectNode, projectNodePaths } from "./paths";
import { copyName, isWithin } from "./tree-actions";
import { uploadProjectFiles } from "./upload";

export const draftId = "draft";
export type Draft = { parentId: string; kind: "text" | "folder" };
type Clipboard = { mode: "cut" | "copy"; nodeIds: string[] };
export type FileQuestion = {
  action: "Move" | "Delete";
  label: string;
  risks: string[];
};

export function folderFor(node: ProjectNode) {
  return node.kind === "folder" ? node.id : (node.parentId ?? node.id);
}

export function createProjectFiles(
  project: ProjectContextValue,
  confirmFile: (request: FileQuestion) => Promise<boolean>,
) {
  const projectId = project.id;
  const [draft, setDraft] = createSignal<Draft>();
  const [editing, setEditing] = createSignal<string | null>(null);
  const [editError, setEditError] = createSignal("");
  const [clipboard, setClipboard] = createSignal<Clipboard>();
  const [error, setError] = createSignal("");
  const [uploading, setUploading] = createSignal(false);
  const [optimistic, setOptimistic] = createSignal<ProjectNode[]>([]);
  // Created and renamed nodes show at once, until a refresh brings the saved ones.
  const nodesById = createMemo(() => {
    const byId = new Map(project.state.nodes.map((node) => [node.id, node]));
    for (const node of optimistic()) byId.set(node.id, node);
    return byId;
  });
  const nodes = createMemo(() => [...nodesById().values()]);
  const paths = createMemo(() => projectNodePaths(nodes()));
  const root = createMemo(() => nodes().find((node) => node.parentId === null));

  const moves = createFileMoves({
    nodes: nodesById,
    mainFile: project.mainFile,
    confirm: (label, risks) => confirmFile({ action: "Move", label, risks }),
    rename,
  });

  function rename(nodeId: string, name: string, parentId: string) {
    return changeFile({
      type: "rename",
      projectId,
      nodeId,
      name,
      parentId,
    });
  }

  const canPaste = createMemo(() =>
    Boolean(clipboard()?.nodeIds.some((id) => nodesById().has(id))),
  );
  // Selected ids that still exist, so deleted and moved-away nodes drop out.
  const selected = createMemo(() =>
    project.fileSelection().filter((id) => nodesById().has(id)),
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

  function siblingNames(parentId: string, except?: string) {
    return nodes()
      .filter((node) => node.parentId === parentId && node.id !== except)
      .map((node) => node.name);
  }

  async function run(task: () => Promise<unknown>, pending?: ProjectNode) {
    setError("");
    if (pending)
      setOptimistic((nodes) => [
        ...nodes.filter((node) => node.id !== pending.id),
        pending,
      ]);
    try {
      await task();
      return true;
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "File operation failed.",
      );
      return false;
    } finally {
      try {
        await project.refreshFiles();
      } finally {
        if (pending)
          setOptimistic((nodes) => nodes.filter((node) => node !== pending));
      }
    }
  }

  function startEdit(id: string) {
    setEditError("");
    setEditing(id);
  }

  function newEntry(kind: Draft["kind"], parentId: string) {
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
    if (pendingDraft) {
      const created = {
        id: crypto.randomUUID(),
        projectId,
        name,
        ...pendingDraft,
      };
      void run(() => changeFile({ type: "create", ...created }), created).then(
        (saved) => {
          if (saved && created.kind === "text")
            project.openFile(created.id, true);
        },
      );
    } else if (node) {
      void run(() => rename(node.id, name, parentId), { ...node, name });
    }
    return true;
  }

  function endEdit() {
    if (editing() === draftId) setDraft(undefined);
    setEditing(null);
    setEditError("");
  }

  async function copyInto(sources: ProjectNode[], parentId: string) {
    const snapshot = nodes();
    const used = new Set(
      siblingNames(parentId).map((name) => name.toLowerCase()),
    );
    for (const source of sources)
      if (isWithin(nodesById(), parentId, source.id))
        throw new Error(`Can't paste ${source.name} inside itself.`);
    await project.saveSources();

    async function copy(source: ProjectNode, parentId: string, name: string) {
      const id = crypto.randomUUID();
      const kind = source.kind;
      const response =
        kind === "folder"
          ? undefined
          : await fetchSource(projectId, source.id, source.name);
      const content = response
        ? encodeSource(new Uint8Array(await response.arrayBuffer()))
        : undefined;
      await changeFile({
        type: "create",
        id,
        projectId,
        parentId,
        name,
        kind,
        content,
      });
      if (kind === "folder")
        for (const child of snapshot)
          if (child.parentId === source.id) await copy(child, id, child.name);
    }

    for (const source of sources) {
      const name = used.has(source.name.toLowerCase())
        ? copyName(source.name, used)
        : source.name;
      used.add(name.toLowerCase());
      await copy(source, parentId, name);
    }
  }

  async function paste(node: ProjectNode) {
    const clip = clipboard();
    if (!clip) return;
    const parentId = folderFor(node);
    if (clip.mode === "copy")
      return copyInto(
        clip.nodeIds.flatMap((id) => nodesById().get(id) ?? []),
        parentId,
      );
    if ((await moves.move(clip.nodeIds, parentId)) && clipboard() === clip)
      setClipboard(undefined);
  }

  async function remove(node: ProjectNode) {
    const doomed = targetIds(node);
    const [first] = doomed;
    if (!first) return;
    const label =
      doomed.length === 1
        ? (paths().get(first) ?? node.name)
        : `${doomed.length} items`;
    if (
      !(await confirmFile({
        action: "Delete",
        label,
        risks: ["This item is deleted for everyone working on this project."],
      }))
    )
      return;
    await run(async () => {
      for (const nodeId of doomed)
        await changeFile({ type: "delete", projectId, nodeId });
    });
  }

  async function download(node: ProjectNode) {
    await project.saveSources();
    const response = await fetchSource(project.id, node.id, node.name);
    downloadFile(await response.blob(), node.name);
  }

  async function upload(files: File[], parentId: string | undefined) {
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
        }),
      );
    } finally {
      setUploading(false);
    }
  }

  function targetIds(node: ProjectNode) {
    return targets(node)
      .filter((target) => target.parentId)
      .map((target) => target.id);
  }

  function copy(node: ProjectNode, mode: Clipboard["mode"]) {
    const nodeIds = targetIds(node);
    if (nodeIds.length) setClipboard({ mode, nodeIds });
  }

  const cutIds = createMemo(() => {
    const clip = clipboard();
    return new Set(clip?.mode === "cut" ? clip.nodeIds : []);
  });

  return {
    nodesById,
    root,
    paths,
    selected,
    targetIds,
    cutIds,
    canPaste,
    draft,
    editing,
    editError,
    error,
    startEdit,
    endEdit,
    newEntry,
    commitName,
    upload,
    uploading,
    remove,
    copy,
    canUndo: moves.canUndo,
    canRedo: moves.canRedo,
    undo: () => (moves.canUndo() ? run(moves.undo) : undefined),
    redo: () => (moves.canRedo() ? run(moves.redo) : undefined),
    move: (ids: string[], parentId: string) =>
      run(() => moves.move(ids, parentId)),
    paste: (node: ProjectNode) => run(() => paste(node)),
    duplicate: (node: ProjectNode) =>
      node.parentId ? run(() => copyInto([node], node.parentId!)) : undefined,
    download: (node: ProjectNode) => run(() => download(node)),
    ignore: (nodeId: string) =>
      run(async () => {
        await project.saveSources();
        await changeFile({ type: "ignore", projectId, nodeId });
      }),
  };
}
