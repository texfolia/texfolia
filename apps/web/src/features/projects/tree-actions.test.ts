import { describe, expect, test } from "bun:test";

import {
  appendGitignoreLine,
  copyName,
  gitignoreLine,
  isWithin,
} from "./tree-actions";

describe("copyName", () => {
  test("adds copy before the extension", () => {
    expect(copyName("main.tex", ["main.tex"])).toBe("main copy.tex");
  });

  test("counts past copies already taken, ignoring case", () => {
    expect(
      copyName("main.tex", ["main.tex", "Main Copy.tex", "main copy 2.tex"]),
    ).toBe("main copy 3.tex");
  });

  test("keeps dotfiles and folders whole", () => {
    expect(copyName(".gitignore", [])).toBe(".gitignore copy");
    expect(copyName("figures", ["figures"])).toBe("figures copy");
  });
});

describe("gitignoreLine", () => {
  test("anchors files and marks folders", () => {
    expect(gitignoreLine("build/main.aux", "text")).toBe("/build/main.aux");
    expect(gitignoreLine("figures", "folder")).toBe("/figures/");
  });
});

describe("appendGitignoreLine", () => {
  test("adds the line on its own row", () => {
    expect(appendGitignoreLine("", "/a")).toBe("/a\n");
    expect(appendGitignoreLine("*.aux", "/a")).toBe("*.aux\n/a\n");
    expect(appendGitignoreLine("*.aux\n", "/a")).toBe("*.aux\n/a\n");
  });

  test("leaves content that already ignores the path", () => {
    expect(appendGitignoreLine("*.aux\r\n/a\r\n", "/a")).toBeNull();
  });
});

describe("isWithin", () => {
  const nodes = new Map([
    ["root", { parentId: null }],
    ["folder", { parentId: "root" }],
    ["file", { parentId: "folder" }],
  ]);

  test("finds the node itself and its ancestors", () => {
    expect(isWithin(nodes, "file", "file")).toBe(true);
    expect(isWithin(nodes, "file", "root")).toBe(true);
    expect(isWithin(nodes, "folder", "file")).toBe(false);
  });
});
