import { expect, test } from "bun:test";

import { projectMetadataVersion } from "#/features/projects/metadata";
import { InvalidSourcePathError } from "#/lib/storage";

import { SourceTree, type TreeNode } from "./source-tree";

const projectId = crypto.randomUUID();
const rootId = crypto.randomUUID();
const mainId = crypto.randomUUID();
const imageId = crypto.randomUUID();
const configId = crypto.randomUUID();

function node(
  id: string,
  name: string,
  kind: TreeNode["kind"],
  objectKey: string | null = null,
  updatedAt = 1000,
): TreeNode {
  return {
    id,
    projectId,
    parentId: id === rootId ? null : rootId,
    name,
    kind,
    objectKey,
    sizeBytes: objectKey ? 10 : 0,
    updatedAt,
  };
}

function tree(extra: TreeNode[] = []) {
  return new SourceTree(
    new Map(
      [
        node(rootId, "project", "folder"),
        node(mainId, "main.tex", "text", "main-1"),
        node(imageId, "figure.png", "binary", "image-1"),
        ...extra,
      ].map((entry) => [entry.id, entry]),
    ),
    null,
  );
}

test("a newer save with its size updates the file", async () => {
  const sources = tree();

  expect(
    sources.apply({
      nodeId: mainId,
      objectKey: "main-2",
      updatedAt: 2000,
      sizeBytes: 42,
    }),
  ).toBe(true);

  const { sources: list } = await sources.snapshot();

  expect(list).toContainEqual({ path: "main.tex", key: "main-2", size: 42 });
});

test("a newer version without a size, or an unknown file, can't be applied", () => {
  const sources = tree();

  expect(
    sources.apply({ nodeId: mainId, objectKey: "main-2", updatedAt: 2000 }),
  ).toBe(false);
  expect(
    sources.apply({
      nodeId: crypto.randomUUID(),
      objectKey: "new",
      updatedAt: 2000,
      sizeBytes: 1,
    }),
  ).toBe(false);
  // Binary files change through uploads, which clear the tree.
  expect(
    sources.apply({
      nodeId: imageId,
      objectKey: "image-2",
      updatedAt: 2000,
      sizeBytes: 1,
    }),
  ).toBe(false);
});

test("an older or identical version leaves the file as it is", async () => {
  const sources = tree();

  expect(
    sources.apply({ nodeId: mainId, objectKey: "main-0", updatedAt: 500 }),
  ).toBe(true);
  expect(
    sources.apply({ nodeId: mainId, objectKey: "main-1", updatedAt: 1500 }),
  ).toBe(true);

  const { sources: list } = await sources.snapshot();

  expect(list).toContainEqual({ path: "main.tex", key: "main-1", size: 10 });
});

test("the structure version matches a tab's, whatever text was saved", async () => {
  const sources = tree();
  const before = await sources.structureVersion();
  sources.apply({
    nodeId: mainId,
    objectKey: "main-2",
    updatedAt: 2000,
    sizeBytes: 1,
  });

  expect(await sources.structureVersion()).toBe(before);

  const nodes = [
    node(rootId, "project", "folder"),
    node(mainId, "main.tex", "text", "anything"),
    node(imageId, "figure.png", "binary", "image-1"),
  ];

  expect(before).toBe(
    await projectMetadataVersion({
      nodes,
      sourceVersions: Object.fromEntries(
        nodes.map((entry) => [
          entry.id,
          { objectKey: entry.objectKey, updatedAt: entry.updatedAt },
        ]),
      ),
      textSource: "live",
    }),
  );
});

test("a snapshot names the config file and versions the saved text", async () => {
  const sources = tree([node(configId, "texfolia.toml", "text", "config-1")]);
  const first = await sources.snapshot();

  expect(first.configKey).toBe("config-1");
  expect(first.sources?.map((source) => source.path).toSorted()).toEqual([
    "figure.png",
    "main.tex",
    "texfolia.toml",
  ]);

  sources.apply({
    nodeId: mainId,
    objectKey: "main-2",
    updatedAt: 2000,
    sizeBytes: 1,
  });

  expect((await sources.snapshot()).version).not.toBe(first.version);
});

test("invalid paths refuse the snapshot", async () => {
  const sources = tree([node(crypto.randomUUID(), "out", "folder")]);

  await expect(sources.snapshot()).rejects.toBeInstanceOf(
    InvalidSourcePathError,
  );
});
