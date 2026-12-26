import { describe, expect, test } from "bun:test";

import { strToU8, zipSync } from "fflate";

import { archiveName, readArchive } from "./archive";

const symlink = [strToU8("/etc/passwd"), { os: 3, attrs: 0xa1ff << 16 }] as [
  Uint8Array<ArrayBuffer>,
  { os: number; attrs: number },
];

describe("reading a ZIP archive", () => {
  test("keeps nested files and empty folders, and tells text from binary", () => {
    const image = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    const latin1 = new Uint8Array([0x63, 0x61, 0x66, 0xe9]);
    const files = readArchive(
      "Upload.zip",
      zipSync({
        "main.tex": strToU8("Zürich"),
        "sections/one/intro.tex": strToU8("Intro"),
        "figures/plot.png": image,
        "old/latin1.tex": latin1,
        "empty/": new Uint8Array(),
        "__MACOSX/._main.tex": new Uint8Array([0]),
        "sections/.DS_Store": new Uint8Array([0]),
        ".git/HEAD": strToU8("ref: refs/heads/main"),
      }),
    );
    expect(files).toEqual([
      { path: "main.tex", kind: "text", content: "Zürich" },
      { path: "sections/one/intro.tex", kind: "text", content: "Intro" },
      {
        path: "figures/plot.png",
        kind: "binary",
        content: image,
        contentType: "image/png",
      },
      {
        path: "old/latin1.tex",
        kind: "binary",
        content: latin1,
        contentType: undefined,
      },
      { path: "empty", kind: "folder" },
    ]);
  });

  test("opens the folder that a desktop puts around a project", () => {
    const wrapped = zipSync({
      "Paper/": new Uint8Array(),
      "Paper/main.tex": strToU8("Text"),
    });
    const paths = (name: string) =>
      readArchive(name, wrapped).map(({ path }) => path);
    expect(paths("Paper.zip")).toEqual(["main.tex"]);
    expect(paths("Paper (1).zip")).toEqual(["main.tex"]);
    // Any other folder may be the project's own.
    expect(paths("Thesis.zip")).toEqual(["Paper", "Paper/main.tex"]);
  });

  test.each([
    ["a path outside the project", { "../main.tex": strToU8("") }, "path"],
    [
      "names that differ by case",
      { "a.tex": strToU8(""), "A.tex": strToU8("") },
      "twice",
    ],
    ["a symbolic link", { link: symlink }, "symbolic link"],
    ["no files", { "empty/": new Uint8Array() }, "no files"],
    [
      "too much content",
      { "big.txt": new Uint8Array(65 * 1024 * 1024) },
      "64 MiB",
    ],
  ])("refuses an archive with %s", (_name, files, reason) => {
    expect(() => readArchive("a.zip", zipSync(files))).toThrow(reason);
  });

  test("refuses what is not an archive", () => {
    expect(() => readArchive("a.zip", strToU8("not a zip"))).toThrow(
      "not a ZIP archive",
    );
  });
});

test("an archive has a name that file systems accept", () => {
  expect(archiveName("Paper: a/b?")).toBe("Paper- a-b-.zip");
  expect(archiveName("...")).toBe("project.zip");
});
