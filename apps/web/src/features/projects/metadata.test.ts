import { expect, test } from "bun:test";

import * as v from "valibot";

import {
  type ProjectMetadata,
  projectMetadataHash,
  projectMetadataSchema,
  projectMetadataVersion,
  projectSourcesFingerprint,
} from "./metadata";

const main = {
  id: "main",
  projectId: "project",
  parentId: "root",
  name: "main.tex",
  kind: "text",
} satisfies ProjectMetadata["nodes"][number];

const metadata = {
  nodes: [
    {
      id: "root",
      projectId: "project",
      parentId: null,
      name: "Project",
      kind: "folder",
    },
    main,
    {
      id: "folder",
      projectId: "project",
      parentId: "root",
      name: "chapters",
      kind: "folder",
    },
    {
      id: "image",
      projectId: "project",
      parentId: "root",
      name: "figure.png",
      kind: "binary",
    },
  ],
  sourceVersions: {
    main: { objectKey: "sources/before.tex", updatedAt: 1 },
    image: { objectKey: "sources/figure.png", updatedAt: 1 },
  },
  canWrite: true,
} satisfies ProjectMetadata;

test("live text exports tolerate autosaves while compilation detects saved text changes", async () => {
  const saved = {
    ...metadata,
    sourceVersions: {
      ...metadata.sourceVersions,
      main: { objectKey: "sources/after.tex", updatedAt: 2 },
    },
  };

  expect(await projectMetadataVersion({ ...saved, textSource: "live" })).toBe(
    await projectMetadataVersion({ ...metadata, textSource: "live" }),
  );
  expect(await projectMetadataVersion(saved)).not.toBe(
    await projectMetadataVersion(metadata),
  );
});

test("live text exports still detect binary source changes", async () => {
  const changed = {
    ...metadata,
    sourceVersions: {
      ...metadata.sourceVersions,
      image: { objectKey: "sources/replacement.png", updatedAt: 2 },
    },
  };

  expect(
    await projectMetadataVersion({ ...changed, textSource: "live" }),
  ).not.toBe(await projectMetadataVersion({ ...metadata, textSource: "live" }));
});

test("live text exports detect created, deleted, renamed, and moved files", async () => {
  const before = await projectMetadataVersion({
    ...metadata,
    textSource: "live",
  });
  for (const nodes of [
    [...metadata.nodes, { ...main, id: "new", name: "new.tex" }],
    metadata.nodes.filter((node) => node.id !== "main"),
    metadata.nodes.map((node) =>
      node.id === "main" ? { ...node, name: "renamed.tex" } : node,
    ),
    metadata.nodes.map((node) =>
      node.id === "main" ? { ...node, parentId: "folder" } : node,
    ),
  ]) {
    expect(
      await projectMetadataVersion({ ...metadata, nodes, textSource: "live" }),
    ).not.toBe(before);
  }
});

test("projectSourcesFingerprint is deterministic across node order and reflects saved object changes", () => {
  const reversed = { ...metadata, nodes: [...metadata.nodes].reverse() };

  expect(projectSourcesFingerprint(reversed)).toBe(
    projectSourcesFingerprint(metadata),
  );
  expect(
    projectSourcesFingerprint({
      ...metadata,
      sourceVersions: {
        ...metadata.sourceVersions,
        main: { objectKey: "sources/after.tex" },
      },
    }),
  ).not.toBe(projectSourcesFingerprint(metadata));
  expect(
    v.parse(projectMetadataSchema, {
      nodes: [],
      sourceVersions: {},
      canWrite: true,
      gitVersion: "git/p/1.json",
    }).gitVersion,
  ).toBe("git/p/1.json");
});

test("the metadata hash ignores key order, so a parsed copy hashes like the server's", async () => {
  const projectId = crypto.randomUUID();
  const id = crypto.randomUUID();
  const server = {
    nodes: [
      {
        id,
        projectId,
        parentId: null,
        name: "main.tex",
        kind: "text" as const,
      },
    ],
    sourceVersions: { [id]: { objectKey: "k1", updatedAt: 1 } },
    canWrite: true,
    canComment: true,
    commentsVersion: "c",
    gitVersion: "g",
    gitBranch: "main",
  } satisfies ProjectMetadata;
  // The browser's copy: parsed, with keys in another order.
  const parsed = v.parse(projectMetadataSchema, {
    gitVersion: "g",
    gitBranch: "main",
    commentsVersion: "c",
    canComment: true,
    canWrite: true,
    sourceVersions: { [id]: { updatedAt: 1, objectKey: "k1" } },
    nodes: [{ kind: "text", name: "main.tex", parentId: null, projectId, id }],
  });

  expect(await projectMetadataHash(parsed)).toBe(
    await projectMetadataHash(server),
  );

  expect(parsed.gitBranch).toBe("main");
  expect(
    await projectMetadataHash({ ...parsed, gitBranch: "review" }),
  ).not.toBe(await projectMetadataHash(server));

  // A pushed save changes it as the server's metadata would change.
  const saved = { objectKey: "k2", updatedAt: 2 };

  expect(
    await projectMetadataHash({
      ...parsed,
      sourceVersions: { ...parsed.sourceVersions, [id]: saved },
    }),
  ).toBe(
    await projectMetadataHash({
      ...server,
      sourceVersions: { [id]: saved },
    }),
  );
  expect(
    await projectMetadataHash({ ...parsed, sourceVersions: { [id]: saved } }),
  ).not.toBe(await projectMetadataHash(parsed));
});
