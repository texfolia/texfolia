import { expect, test } from "bun:test";

import {
  CompletionContext,
  type CompletionSource,
  completionStatus,
} from "@codemirror/autocomplete";
import { EditorState } from "@codemirror/state";

import { fileProfile } from "./file-profile";
import { sourceExtensions } from "./source-extensions";

test("dock features follow the extension, including mixed-case paths", () => {
  expect(fileProfile("notes/main.TeX")).toMatchObject({
    latex: true,
    completion: true,
    spelling: true,
    analyze: true,
  });
  expect(fileProfile("class.cls")).toMatchObject({
    latex: true,
    spelling: false,
  });
  expect(fileProfile("refs.bib")).toMatchObject({
    latex: false,
    analyze: true,
  });
  expect(fileProfile("notes.md")).toMatchObject({
    markdown: true,
    preview: "markdown",
  });
  expect(fileProfile("notes.md.log")).toMatchObject({
    markdown: false,
    preview: "text",
    completion: false,
  });
  expect(fileProfile("papers/paper.PDF").preview).toBe("pdf");
  expect(fileProfile("photo.png").preview).toBe("image");
  expect(fileProfile("data.bin").preview).toBe("download");
});

test("typing a TeX command starts CodeMirror suggestions only in supported files", () => {
  function type(path: string) {
    const { language, extensions } = sourceExtensions(
      path,
      fileProfile(path),
      () => false,
    );
    const state = EditorState.create({ extensions: [language, extensions] });
    return state.update({
      changes: { from: 0, insert: "\\sec" },
      selection: { anchor: 4 },
      userEvent: "input.type",
    }).state;
  }
  const tex = type("main.tex");

  expect(completionStatus(tex)).toBe("pending");
  expect(tex.languageDataAt("autocomplete", 4).length).toBeGreaterThan(0);
  expect(completionStatus(type("notes.txt"))).toBeNull();
});

test("TOML syntax applies to every TOML file and Texfolia suggestions only to the root config", async () => {
  async function suggestions(path: string, doc: string) {
    const { language, extensions } = sourceExtensions(
      path,
      fileProfile(path),
      () => false,
    );
    const state = EditorState.create({
      doc,
      extensions: [language, extensions],
    });
    const context = new CompletionContext(state, doc.length, true);
    const sources = state.languageDataAt<CompletionSource>(
      "autocomplete",
      doc.length,
    );
    const results = await Promise.all(sources.map((source) => source(context)));
    return results.flatMap((result) => result?.options ?? []);
  }

  expect(fileProfile("other.TOML").language).toBe("toml");
  expect(await suggestions("nested/texfolia.toml", "[comp")).toEqual([]);
  expect(await suggestions("texfolia.toml", "[comp")).toContainEqual(
    expect.objectContaining({ label: "compile", apply: "compile]" }),
  );
  expect(await suggestions("texfolia.toml", "[compile]\neng")).toContainEqual(
    expect.objectContaining({ label: "engine", apply: "engine = " }),
  );
  expect(
    await suggestions("texfolia.toml", "[compile]\nengine = xe"),
  ).toContainEqual(
    expect.objectContaining({ label: "xelatex", apply: '"xelatex"' }),
  );
  expect(await suggestions("texfolia.toml", "[fmt]\nwrap = ")).toContainEqual(
    expect.objectContaining({ label: "true", apply: "true" }),
  );
});
