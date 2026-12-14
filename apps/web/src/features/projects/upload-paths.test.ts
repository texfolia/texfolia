import { describe, expect, test } from "bun:test";

import { projectUploadPaths } from "./upload-paths";

describe("projectUploadPaths", () => {
  test("strips a shared top-level folder and names the project after it", () => {
    expect(
      projectUploadPaths(["paper/main.tex", "paper/figures/plot.pdf"]),
    ).toEqual({ name: "paper", paths: ["main.tex", "figures/plot.pdf"] });
  });

  test("keeps loose files as they are", () => {
    expect(projectUploadPaths(["main.tex", "refs.bib"])).toEqual({
      name: "",
      paths: ["main.tex", "refs.bib"],
    });
  });

  test("names a single file's project after the file", () => {
    expect(projectUploadPaths(["thesis.tex"])).toEqual({
      name: "thesis",
      paths: ["thesis.tex"],
    });
  });

  test("keeps folders when files come from more than one", () => {
    expect(projectUploadPaths(["a/main.tex", "b/refs.bib"])).toEqual({
      name: "",
      paths: ["a/main.tex", "b/refs.bib"],
    });
  });

  test("keeps a loose file beside a folder", () => {
    expect(projectUploadPaths(["paper/main.tex", "refs.bib"])).toEqual({
      name: "",
      paths: ["paper/main.tex", "refs.bib"],
    });
  });
});
