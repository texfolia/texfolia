import { expect, test } from "bun:test";

import { decodeSource, maxSourceFileBytes } from "~/lib/source-files";

import type { ProjectNode } from "./paths";
import { uploadProjectFiles } from "./upload";

const root: ProjectNode = {
  projectId: "paper",
  id: "root",
  kind: "folder",
  parentId: null,
  name: "/",
};
const figures: ProjectNode = {
  ...root,
  id: "fig",
  parentId: root.id,
  name: "figures",
};

function drop(path: string, bytes = new Uint8Array([1, 2, 3])) {
  const parts = path.split("/");
  return { path: parts, file: new File([bytes], parts.at(-1)!) };
}

function fixture() {
  const created: ProjectNode[] = [];
  const contents = new Map<string, Uint8Array>();
  function upload(...dropped: ReturnType<typeof drop>[]) {
    return uploadProjectFiles({
      targetParentId: root.id,
      nodes: [root, figures],
      dropped,
      async create({ content, ...input }) {
        const node = {
          ...input,
          id: crypto.randomUUID(),
          projectId: root.projectId,
        };
        if (content) contents.set(node.name, decodeSource(content));
        created.push(node);
        return node;
      },
    });
  }
  return { created, contents, upload };
}

test("merges existing folders and reuses the created parent for sibling files", async () => {
  const { created, upload, contents } = fixture();
  const files = await upload(
    drop("Figures/plots/a.png"),
    drop("figures/plots/b.pdf"),
    drop("main.tex"),
  );

  expect(created.map((n) => n.name)).toEqual([
    "plots",
    "a.png",
    "b.pdf",
    "main.tex",
  ]);
  expect(created[0]?.parentId).toBe(figures.id);
  expect(files.map((n) => n.parentId)).toEqual([
    created[0]!.id,
    created[0]!.id,
    root.id,
  ]);
  expect(files.map((n) => n.kind)).toEqual(["binary", "binary", "text"]);
  expect(contents.get("a.png")).toEqual(new Uint8Array([1, 2, 3]));
});

for (const path of [
  "MAIN.TEX",
  "main.tex/nested",
  "figures",
  "figures/../escape.tex",
  "bad:name",
]) {
  test(`validates the whole batch before writing ${path}`, async () => {
    const { created, upload } = fixture();

    await expect(upload(drop("main.tex"), drop(path))).rejects.toThrow();
    expect(created).toEqual([]);
  });
}

test("rejects an oversized file before writing earlier files", async () => {
  const { created, upload } = fixture();
  const large = drop("large.png");
  Object.defineProperty(large.file, "size", { value: maxSourceFileBytes + 1 });

  await expect(upload(drop("main.tex"), large)).rejects.toThrow("exceeds");
  expect(created).toEqual([]);
});
