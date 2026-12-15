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
import { githubDarkStyle } from "@uiw/codemirror-themes-all";

import {
  presetVariant,
  themeFamilies,
  type ThemeVariant,
  type VariantId,
} from "./catalog";
import { contrast, isHex } from "./color";
import { roleKeys } from "./roles";
import { editorTheme } from "./theme-extensions";
import { appearanceStorageKey, resolveVariant } from "./themes";

const variants = themeFamilies.flatMap((family) => family.variants);
const variant = (id: string) => presetVariant(id as VariantId);

test("every preset has a mode and readable hex background and text", () => {
  expect(themeFamilies[0]!.name).toBe("Texfolia");
  expect(variants.length).toBeGreaterThanOrEqual(58);
  expect(new Set(variants.map((item) => item.id)).size).toBe(variants.length);

  for (const item of variants) {
    expect({ id: item.id, mode: item.mode }).toEqual({
      id: item.id,
      mode: expect.stringMatching(/^(light|dark)$/),
    });
    expect([
      item.id,
      isHex(item.colors.background),
      isHex(item.colors.foreground),
    ]).toEqual([item.id, true, true]);
  }
});

test("Texfolia highlights like the shadcn docs, and GitHub Dark like @uiw's theme", () => {
  expect(variant("texfolia/light").colors).toMatchObject({
    background: "#ffffff",
    command: "#d73a49",
    math: "#005cc5",
    argument: "#032f62",
    environment: "#6f42c1",
    comment: "#6a737d",
  });

  const keyword = githubDarkStyle.find((style) =>
    [style.tag].flat().includes(tags.keyword),
  );

  expect(variant("github/dark").colors.command).toBe(
    keyword!.color!.toLowerCase(),
  );
});

test("all Catppuccin flavors and the common CodeMirror themes are presets", () => {
  for (const id of [
    "catppuccin/latte",
    "catppuccin/frappe",
    "catppuccin/macchiato",
    "catppuccin/mocha",
    "one-dark/dark",
    "dracula/dark",
    "tokyo-night/storm",
    "solarized/light",
    "vs-code/dark",
  ])
    expect(variant(id).id).toBe(id as VariantId);

  expect(variant("catppuccin/latte").mode).toBe("light");
  expect(variant("catppuccin/mocha").mode).toBe("dark");
});

test("resolution fills every role with a hex color, once per variant", () => {
  for (const item of variants) {
    const theme = resolveVariant(item);

    expect(resolveVariant(item)).toBe(theme);
    expect(roleKeys.filter((key) => !isHex(theme.colors[key]))).toEqual([]);

    for (const [key, value] of Object.entries(item.colors))
      expect(theme.colors[key as keyof typeof theme.colors]).toBe(value);
  }
});

test("derived status colors and accent text are readable on every preset", () => {
  for (const item of variants) {
    const { colors } = resolveVariant(item);
    const low = (["danger", "warning", "success", "info"] as const).filter(
      (key) => contrast(colors[key], colors.background) < 4.5,
    );

    expect({ id: item.id, low }).toEqual({ id: item.id, low: [] });
    expect({
      id: item.id,
      accentText: contrast(colors.accentForeground, colors.accent) >= 4.5,
    }).toEqual({ id: item.id, accentText: true });
  }
});

test("the editor theme is dark exactly when its variant is", () => {
  for (const item of variants) {
    const state = EditorState.create({
      extensions: editorTheme(resolveVariant(item)),
    });

    expect([item.id, state.facet(EditorView.darkTheme)]).toEqual([
      item.id,
      item.mode === "dark",
    ]);
  }
});

function styleFor(
  item: ThemeVariant,
  ...tagList: Parameters<typeof highlightingFor>[1]
) {
  const state = EditorState.create({
    extensions: editorTheme(resolveVariant(item)),
  });
  return highlightingFor(state, tagList);
}

test("LaTeX tags and their parent tags share a role's color", () => {
  const dracula = variant("dracula/dark");

  expect(styleFor(dracula, latexTags.command)).not.toBeNull();
  expect(styleFor(dracula, latexTags.command)).toBe(
    styleFor(dracula, tags.keyword),
  );
  expect(styleFor(dracula, latexTags.argument)).toBe(
    styleFor(dracula, tags.string),
  );
});

test("Catppuccin flavors distinguish LaTeX commands, arguments and numbers", () => {
  for (const id of ["latte", "frappe", "macchiato", "mocha"]) {
    const flavor = variant(`catppuccin/${id}`);
    const styles = [latexTags.command, latexTags.argument, tags.number].map(
      (tag) => styleFor(flavor, tag),
    );

    expect(styles).not.toContain(null);
    expect(new Set(styles).size).toBe(3);
  }
});

test("page theme modules load no CodeMirror, which every page would load", async () => {
  const build = await Bun.build({
    entrypoints: ["./themes.ts", "./page-theme.ts", "./catalog.ts"].map(
      (path) => new URL(path, import.meta.url).pathname,
    ),
    target: "browser",
    metafile: true,
  });
  const inputs = Object.keys(build.metafile?.inputs ?? {});

  expect(inputs.some((input) => input.endsWith("catalog.generated.ts"))).toBe(
    true,
  );
  expect(inputs.filter((input) => input.includes("node_modules"))).toEqual([]);
});

test("cached appearance is per account", () => {
  expect(appearanceStorageKey("alice")).not.toBe(appearanceStorageKey("bob"));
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
