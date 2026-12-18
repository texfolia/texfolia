import { CONFIG_FILENAME } from "@texfolia/latex";
import { createUndoStack } from "@ui-sdk/core";
import { createSignal } from "solid-js";

import type { ProjectNode } from "./paths";
import { isWithin } from "./tree-actions";

type Move = { nodeId: string; name: string; from: string; to: string };
type Batch = readonly Move[];

export function createFileMoves(options: {
  nodes: () => Map<string, ProjectNode>;
  mainFile: () => { id: string; path: string } | undefined;
  confirm: (label: string, risks: string[]) => Promise<boolean>;
  rename: (nodeId: string, name: string, parentId: string) => Promise<unknown>;
}) {
  // One snapshot per drop, including multi-selection. Never store the entire history in a snapshot.
  const history = createUndoStack<Batch>([]);
  const [current, setCurrent] = createSignal<Batch>([]);
  const [canRedo, setCanRedo] = createSignal(false);
  let busy = false;

  function risks(batch: Batch) {
    const byId = options.nodes();
    const main = options.mainFile();
    const warnings: string[] = [];
    for (const { nodeId, name, from } of batch) {
      if (main && isWithin(byId, main.id, nodeId))
        warnings.push(
          main.id === nodeId
            ? `${name} is the project's main document. Builds compile it from ${main.path}, so they can fail until you choose the main document again in project settings.`
            : `${name} holds the project's main document, ${main.path}. Builds can fail until you choose the main document again in project settings.`,
        );
      if (name === CONFIG_FILENAME && byId.get(from)?.parentId === null)
        warnings.push(
          `${CONFIG_FILENAME} only applies at the top of the project. Anywhere else, its compile, spelling and formatting settings stop applying.`,
        );
    }
    return warnings;
  }

  function validate(batch: Batch, undo: boolean) {
    const nodes = options.nodes();
    const taken = new Set(
      [...nodes.values()].map(
        (node) => `${node.parentId}/${node.name.toLowerCase()}`,
      ),
    );
    for (const { nodeId, name, from, to } of batch) {
      const parentId = undo ? from : to;
      const node = nodes.get(nodeId);
      if (!node || nodes.get(parentId)?.kind !== "folder")
        throw new Error(`${name} or its folder no longer exists.`);
      if (node.name !== name || node.parentId !== (undo ? to : from))
        throw new Error(`${name} has been renamed or moved.`);
      if (isWithin(nodes, parentId, nodeId))
        throw new Error(`Can't move ${name} inside itself.`);
      const key = `${parentId}/${name.toLowerCase()}`;
      if (taken.has(key))
        throw new Error(`There's already a file or folder named ${name}.`);
      taken.add(key);
    }
  }

  async function apply(action: "move" | "undo" | "redo", next?: Batch) {
    if (busy || (action === "undo" && !history.canUndo())) return false;
    const undo = action === "undo";
    const batch = undo ? current() : action === "redo" ? history.redo() : next;
    if (!batch?.length) return false;
    busy = true;
    let applied = false;
    try {
      if (!undo) {
        const warnings = risks(batch);
        if (
          warnings.length &&
          !(await options.confirm(
            batch.length === 1 ? batch[0]!.name : `${batch.length} items`,
            warnings,
          ))
        )
          return false;
      }
      validate(batch, undo);
      for (const { nodeId, name, from, to } of batch)
        await options.rename(nodeId, name, undo ? from : to);
      if (action === "move") history.record(batch);
      setCurrent(undo ? (history.undo() ?? []) : batch);
      applied = true;
      return true;
    } finally {
      if (action === "redo" && !applied) history.undo();
      setCanRedo(history.canRedo());
      busy = false;
    }
  }
  return {
    canUndo: () => current().length > 0 && history.canUndo(),
    canRedo,
    undo: () => apply("undo"),
    redo: () => apply("redo"),
    move(ids: string[], to: string) {
      const nodes = options.nodes();
      return apply(
        "move",
        ids.flatMap((nodeId) => {
          const node = nodes.get(nodeId);
          return node?.parentId && node.parentId !== to
            ? [{ nodeId, name: node.name, from: node.parentId, to }]
            : [];
        }),
      );
    },
  };
}
