import { expect, test } from "bun:test";

import { ensureSyntaxTree, highlightingFor } from "@codemirror/language";
import { highlightTree, tagHighlighter, tags } from "@lezer/highlight";
import {
  bibtexLanguage,
  latex,
  latexTags,
} from "@texfolia/codemirror-lang-latex";
import { EditorState, EditorView, type Extension } from "@uiw/react-codemirror";
import * as v from "valibot";

import {
  appearanceSchema,
  defaultAppearance,
  migrateAppearance,
  selectedTheme,
} from "./appearance";
import { editorTheme, themeExtension } from "./theme-extensions";
import {
  appearanceStorageKey,
  catalogTheme,
  contrast,
  legacyAppearanceStorageKey,
  resolveTheme,
  themeCatalog,
} from "./themes";

test("catalog has unique themes with matching CodeMirror extensions and modes", () => {
  expect(themeCatalog.length).toBeGreaterThanOrEqual(8);
  expect(new Set(themeCatalog.map((theme) => theme.id)).size).toBe(
    themeCatalog.length,
  );
  for (const definition of themeCatalog) {
    const resolved = resolveTheme(definition);
    expect(themeExtension(definition.id)).toBe(themeExtension(definition.id));
    const extension = editorTheme(resolved);
    expect(resolved.variables["--background"]).toBe(
      definition.settings.background,
    );
    expect(resolved.variables["--foreground"]).toBe(
      definition.settings.foreground,
    );
    expect(
      EditorState.create({ extensions: extension }).facet(EditorView.darkTheme),
    ).toBe(definition.mode === "dark");
  }
  const dracula = resolveTheme(catalogTheme("dracula"));
  expect(dracula.variables["--selection"]).toBe(dracula.settings.selection!);
  expect(dracula.variables["--ring"]).toBe(dracula.settings.caret!);
  expect(dracula.variables["--brand"]).toBe(dracula.settings.caret!);
  expect(dracula.variables["--brand-foreground"]).toBe(
    dracula.settings.background,
  );
  // GitHub Light has no caret, and Solarized Dark's red caret is too faint.
  for (const id of ["githubLight", "solarizedDark"] as const)
    expect(resolveTheme(catalogTheme(id)).variables["--brand"]).toBe(
      catalogTheme(id).settings.foreground,
    );
  expect(dracula.variables["--sidebar"]).toContain(dracula.settings.background);
  expect(
    resolveTheme({
      ...catalogTheme("dracula"),
      settings: {
        ...catalogTheme("dracula").settings,
        gutterBorder: "1px solid #ffffff10",
      },
    }).variables["--border"],
  ).toBe("#ffffff10");
  expect(
    resolveTheme({
      ...catalogTheme("githubLight"),
      settings: {
        ...catalogTheme("githubLight").settings,
        gutterBorder: "none",
      },
    }).variables["--border"],
  ).not.toBe("none");
});

test("theme highlighting handles the inherited LaTeX tags", () => {
  const state = EditorState.create({
    extensions: editorTheme(resolveTheme(catalogTheme("dracula"))),
  });
  expect(highlightingFor(state, [latexTags.command])).toBe(
    highlightingFor(state, [tags.keyword]),
  );
  expect(highlightingFor(state, [latexTags.argument])).toBe(
    highlightingFor(state, [tags.string]),
  );
  expect(highlightingFor(state, [latexTags.command])).not.toBeNull();
});

test("appearance v2 is account-scoped, follows GitHub system modes, and has no import variant", () => {
  expect(selectedTheme(defaultAppearance.selection, false).id).toBe(
    "githubLight",
  );
  expect(selectedTheme(defaultAppearance.selection, true).id).toBe(
    "githubDark",
  );
  expect(appearanceStorageKey("alice")).not.toBe(appearanceStorageKey("bob"));
  expect(appearanceStorageKey("alice")).not.toBe(
    legacyAppearanceStorageKey("alice"),
  );
  const saved = {
    selection: { kind: "theme", id: "dracula" },
    pdfMode: "match",
  } satisfies import("./appearance").Appearance;
  expect(v.parse(appearanceSchema, JSON.parse(JSON.stringify(saved)))).toEqual(
    saved,
  );
  expect(
    v.safeParse(appearanceSchema, {
      selection: { kind: "imported", theme: {} },
    }).success,
  ).toBe(false);
  expect(
    v.safeParse(appearanceSchema, {
      selection: { kind: "theme", id: "missing" },
    }).success,
  ).toBe(false);
});

test("migration keeps surviving ids and PDF mode, and defaults imported or removed themes", () => {
  for (const selection of [
    { kind: "imported", theme: { name: "Old" } },
    { kind: "bundled", id: "texfolia" },
    { kind: "bundled", id: "oneDark" },
    { kind: "theme", id: "removed" },
  ]) {
    expect(migrateAppearance({ selection, pdfMode: "match" })).toEqual({
      selection: { kind: "system" },
      pdfMode: "match",
    });
  }
  expect(
    migrateAppearance({
      selection: { kind: "bundled", id: "dracula" },
      pdfMode: "match",
    }),
  ).toEqual({ selection: { kind: "theme", id: "dracula" }, pdfMode: "match" });
  expect(migrateAppearance(null)).toEqual(defaultAppearance);
  expect(migrateAppearance({ selection: { kind: "system" } })).toEqual(
    defaultAppearance,
  );
});

function highlighted(doc: string, extension: Extension) {
  const state = EditorState.create({ doc, extensions: [extension] });
  const tree = ensureSyntaxTree(state, doc.length, 500);
  if (!tree) throw new Error("Parser did not finish");
  const spans: { text: string; style: string }[] = [];
  highlightTree(
    tree,
    tagHighlighter([
      { tag: latexTags.command, class: "command" },
      { tag: latexTags.environment, class: "environment" },
      { tag: latexTags.math, class: "math" },
      { tag: latexTags.argument, class: "argument" },
      { tag: latexTags.option, class: "option" },
      { tag: latexTags.bibField, class: "field" },
      { tag: tags.comment, class: "comment" },
      { tag: tags.string, class: "string" },
    ]),
    (from, to, style) => spans.push({ text: doc.slice(from, to), style }),
  );
  return spans;
}

test("rich LaTeX grammar emits distinct command, environment, math, argument, option and comment tags", () => {
  const spans = highlighted(
    "\\documentclass[letterpaper]{article}\n\\begin{document}\n% Hello\n\\textbf{word} $x+2$\n\\end{document}",
    latex({ enableAutocomplete: false, enableLinting: false }),
  );
  expect(spans).toContainEqual({ text: "\\documentclass", style: "command" });
  expect(spans).toContainEqual({ text: "document", style: "environment" });
  expect(
    spans.some((span) => span.style === "math" && span.text.includes("x")),
  ).toBe(true);
  expect(
    spans.some(
      (span) => span.style === "argument" && span.text.includes("word"),
    ),
  ).toBe(true);
  expect(
    spans.some(
      (span) => span.style === "option" && span.text.includes("letterpaper"),
    ),
  ).toBe(true);
  expect(
    spans.some(
      (span) => span.style === "comment" && span.text.includes("Hello"),
    ),
  ).toBe(true);
});

test("BibTeX field names and nested values are independently themeable", () => {
  const spans = highlighted(
    '@article{key,\n title = {A {nested} title},\n author = "Somebody",\n year = 2026\n}',
    bibtexLanguage,
  );
  expect(spans).toContainEqual({ text: "title", style: "field" });
  expect(spans).toContainEqual({ text: "author", style: "field" });
  expect(
    spans.some(
      (span) => span.style === "string" && span.text.includes("nested"),
    ),
  ).toBe(true);
});

test("theme metadata loads neither CodeMirror nor Zod, which every page would load", async () => {
  const build = await Bun.build({
    entrypoints: [
      new URL("../../theme/theme-bootstrap.ts", import.meta.url).pathname,
    ],
    target: "browser",
    metafile: true,
  });
  const inputs = Object.keys(build.metafile?.inputs ?? {});
  expect(inputs.some((input) => input.endsWith("themes.ts"))).toBe(true);
  expect(inputs.filter((input) => input.includes("node_modules"))).toEqual([]);
});

test("the brand color reads as text on every theme's background", () => {
  for (const definition of themeCatalog) {
    const { variables } = resolveTheme(definition);
    // Solarized Light's own text is 4.1:1, so a theme may fall back to fg.
    expect({
      theme: definition.id,
      readable:
        variables["--brand"] === definition.settings.foreground ||
        contrast(variables["--brand"], definition.settings.background) >= 4.5,
    }).toEqual({ theme: definition.id, readable: true });
  }
});

test("status colors stand out from every theme's background", () => {
  for (const definition of themeCatalog) {
    const { variables } = resolveTheme(definition);
    for (const name of ["--success", "--warning", "--info"] as const)
      // WCAG 1.4.11, for graphics such as a compile's status dot.
      expect({
        theme: definition.id,
        name,
        visible: contrast(variables[name], definition.settings.background) >= 3,
      }).toEqual({ theme: definition.id, name, visible: true });
  }
});
