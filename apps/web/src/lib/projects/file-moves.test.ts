import { expect, test } from "bun:test";

import { createFileMoves } from "./file-moves";
import type { ProjectNode } from "./paths";

function fileMoves(confirm = async () => true) {
  const nodes = new Map<string, ProjectNode>();
  for (const id of ["root", "notes", "main.tex", "refs.bib"]) {
    nodes.set(id, {
      id,
      projectId: "project",
      name: id,
      parentId: id === "root" ? null : "root",
      kind: id.includes(".") ? "text" : "folder",
    });
  }
  const moves = createFileMoves({
    nodes: () => nodes,
    mainFile: () => ({ id: "main.tex", path: "main.tex" }),
    confirm,
    async rename(id, name, parentId) {
      nodes.set(id, { ...nodes.get(id)!, parentId, name });
    },
  });
  return { nodes, moves };
}

test("a multi-file move undoes as one step and cancelled redo stays available", async () => {
  let approved = true;
  const { nodes, moves } = fileMoves(async () => approved);
  await moves.move(["main.tex", "refs.bib"], "notes");
  await moves.undo();
  approved = false;
  await moves.redo();

  expect(nodes.get("main.tex")?.parentId).toBe("root");
  expect(nodes.get("refs.bib")?.parentId).toBe("root");
  expect(moves.canUndo()).toBe(false);
  expect(moves.canRedo()).toBe(true);

  approved = true;
  await moves.redo();

  expect(nodes.get("refs.bib")?.parentId).toBe("notes");
  expect(moves.canRedo()).toBe(false);
});

test("a stale undo cannot overwrite a collaborator's rename", async () => {
  const { nodes, moves } = fileMoves();
  await moves.move(["refs.bib"], "notes");
  nodes.get("refs.bib")!.name = "sources.bib";

  await expect(moves.undo()).rejects.toThrow("renamed or moved");
  expect(nodes.get("refs.bib")?.name).toBe("sources.bib");
  expect(moves.canUndo()).toBe(true);
});
