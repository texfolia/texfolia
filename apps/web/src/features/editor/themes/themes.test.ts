import { expect, test } from "bun:test";

import { ensureSyntaxTree, highlightingFor } from "@codemirror/language";
import { EditorState, type Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { highlightTree, tagHighlighter, tags } from "@lezer/highlight";
import {
  bibtexLanguage,
  latex,
  latexTags,
} from "@texfolia/codemirror-lang-latex";
import * as v from "valibot";

import {
  appearanceSchema,
  copyPalette,
  customThemeSchema,
  defaultAppearance,
  parseSavedAppearance,
  selectedTheme,
} from "./appearance";
import { editorTheme, themeExtension } from "./theme-extensions";
import {
  appearanceStorageKey,
  catalogTheme,
  contrast,
  resolveTheme,
  themeCatalog,
} from "./themes";

test("catalog has unique themes with matching CodeMirror extensions and modes", () => {
  expect(themeCatalog.length).toBeGreaterThanOrEqual(18);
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

test("Catppuccin flavors distinguish LaTeX commands, arguments and numbers", () => {
  for (const id of [
    "catppuccinLatte",
    "catppuccinFrappe",
    "catppuccinMacchiato",
    "catppuccinMocha",
  ] as const) {
    const theme = catalogTheme(id);
    const state = EditorState.create({ extensions: themeExtension(id) });
    const tokens = [latexTags.command, latexTags.argument, tags.number].map(
      (tag) => highlightingFor(state, [tag]),
    );

    expect(theme.mode).toBe(id === "catppuccinLatte" ? "light" : "dark");
    expect(tokens).not.toContain(null);
    expect(new Set(tokens).size).toBe(3);
  }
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

test("a saved appearance keeps its PDF mode and defaults removed themes", () => {
  for (const selection of [{ kind: "theme", id: "removed" }]) {
    expect(parseSavedAppearance({ selection, pdfMode: "match" })).toEqual({
      selection: { kind: "system" },
      pdfMode: "match",
    });
  }

  expect(
    parseSavedAppearance({
      selection: { kind: "theme", id: "dracula" },
      pdfMode: "match",
    }),
  ).toEqual({ selection: { kind: "theme", id: "dracula" }, pdfMode: "match" });
  expect(parseSavedAppearance(null)).toEqual(defaultAppearance);
  expect(parseSavedAppearance({ selection: { kind: "system" } })).toEqual(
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
    latex({ enableAutocomplete: false }),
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
    entrypoints: [new URL("./themes.ts", import.meta.url).pathname],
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

    expect({
      theme: definition.id,
      readable:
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

test("all presets can seed a readable custom palette", () => {
  for (const theme of themeCatalog) {
    const palette = copyPalette(theme);

    expect(
      contrast(theme.settings.syntax, theme.settings.background),
    ).toBeGreaterThanOrEqual(4.5);
    expect(v.parse(customThemeSchema, palette)).toEqual(palette);
    expect(palette.syntax).toEqual(theme.settings.syntax);
  }
});

test("custom colors survive a round trip and drive the app and CodeMirror", () => {
  const palette = {
    ...copyPalette(catalogTheme("midnight")),
    accent: "#ffcc88",
    syntax: "#aaddff",
  };
  const appearance = {
    selection: { kind: "custom", id: palette.id },
    customThemes: [palette],
    pdfMode: "match",
  } satisfies import("./appearance").Appearance;
  const saved = parseSavedAppearance(JSON.parse(JSON.stringify(appearance)));

  expect(saved).toEqual(appearance);

  const resolved = resolveTheme(
    selectedTheme(saved.selection, false, saved.customThemes),
  );

  expect(resolved.variables["--primary"]).toBe(palette.accent);
  expect(resolved.variables["--syntax"]).toBe(palette.syntax);

  const state = EditorState.create({ extensions: editorTheme(resolved) });

  expect(state.facet(EditorView.darkTheme)).toBe(true);
  expect(highlightingFor(state, [latexTags.command])).not.toBeNull();
  expect(selectedTheme({ kind: "system" }, false, saved.customThemes).id).toBe(
    "githubLight",
  );
});

test("rejects missing or duplicate custom palettes, CSS values and unreadable text", () => {
  const item = copyPalette(catalogTheme("githubLight"));
  const selection = { kind: "custom", id: item.id };
  for (const customThemes of [
    [],
    [item, item],
    [{ ...item, name: "   " }],
    [{ ...item, accent: "var(--accent)" }],
    [{ ...item, syntax: "#ffffffe0" }],
    [{ ...item, foreground: item.background }],
  ])
    expect(
      v.safeParse(appearanceSchema, { selection, customThemes }).success,
    ).toBe(false);
});
