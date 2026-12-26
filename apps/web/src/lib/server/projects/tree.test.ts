import { describe, expect, test } from "bun:test";

import {
  buildNodePaths,
  normalizeRelativePath,
  pickMainFile,
  sanitizeNodeName,
} from "./tree";

describe("project paths", () => {
  test("sanitizes node names and normalizes relative paths", () => {
    expect(sanitizeNodeName("main.tex")).toBe("main.tex");
    expect(sanitizeNodeName("../secret.tex")).toBeNull();
    expect(sanitizeNodeName("a/b.tex")).toBeNull();
    expect(normalizeRelativePath("/sections/intro.tex")).toBe(
      "sections/intro.tex",
    );
    expect(normalizeRelativePath("sections/../main.tex")).toBeNull();
  });

  test("builds nested node paths and picks main.tex", () => {
    const now = new Date();
    const nodes = buildNodePaths([
      {
        id: "folder-1",
        projectId: "p1",
        parentId: null,
        name: "sections",
        kind: "folder",
        objectKey: null,
        sizeBytes: 0n,
        draft: false,
        updatedAt: now,
      },
      {
        id: "file-2",
        projectId: "p1",
        parentId: "folder-1",
        name: "intro.tex",
        kind: "text",
        objectKey: "k2",
        sizeBytes: 42n,
        draft: false,
        updatedAt: now,
      },
      {
        id: "file-1",
        projectId: "p1",
        parentId: null,
        name: "main.tex",
        kind: "text",
        objectKey: "k1",
        sizeBytes: 120n,
        draft: false,
        updatedAt: now,
      },
    ]);

    expect(nodes.map((n) => n.path)).toEqual([
      "sections",
      "main.tex",
      "sections/intro.tex",
    ]);
    expect(pickMainFile(nodes)?.path).toBe("main.tex");
    expect(pickMainFile(nodes, "sections/intro.tex")?.path).toBe(
      "sections/intro.tex",
    );
  });
});
