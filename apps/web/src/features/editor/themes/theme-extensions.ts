import {
  HighlightStyle,
  syntaxHighlighting,
  type TagStyle,
} from "@codemirror/language";
import type { Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { tags as t } from "@lezer/highlight";
import { dracula } from "@uiw/codemirror-theme-dracula";
import { githubDark, githubLight } from "@uiw/codemirror-theme-github";
import { gruvboxDark, gruvboxLight } from "@uiw/codemirror-theme-gruvbox-dark";
import { nord } from "@uiw/codemirror-theme-nord";
import { solarizedDark, solarizedLight } from "@uiw/codemirror-theme-solarized";
import { tokyoNight } from "@uiw/codemirror-theme-tokyo-night";
import { tokyoNightDay } from "@uiw/codemirror-theme-tokyo-night-day";
import { vscodeDark, vscodeLight } from "@uiw/codemirror-theme-vscode";

import type { ClassicThemeId } from "./theme-catalog";
import {
  catalogTheme,
  isThemeId,
  type resolveTheme,
  type ThemeDefinition,
  type ThemeId,
} from "./themes";

const classicExtensions: Record<ClassicThemeId, Extension> = {
  dracula,
  githubDark,
  githubLight,
  gruvboxDark,
  gruvboxLight,
  nord,
  solarizedDark,
  solarizedLight,
  tokyoNight,
  tokyoNightDay,
  vscodeDark,
  vscodeLight,
};

function createThemeExtension(
  definition: ThemeDefinition,
  styles: readonly TagStyle[],
): Extension {
  const { settings, mode } = definition;
  const gutters: Record<string, string> = {};
  if (settings.gutterBackground)
    gutters.backgroundColor = settings.gutterBackground;
  if (settings.gutterForeground) gutters.color = settings.gutterForeground;
  if (settings.gutterBorder) gutters.borderRightColor = settings.gutterBorder;

  const activeLineGutter: Record<string, string> = {};
  if (settings.gutterActiveForeground)
    activeLineGutter.color = settings.gutterActiveForeground;
  if (settings.lineHighlight)
    activeLineGutter.backgroundColor = settings.lineHighlight;

  const rules: Record<string, Record<string, string>> = {
    "&": {
      backgroundColor: settings.background,
      color: settings.foreground,
    },
    ".cm-gutters": gutters,
    ".cm-activeLineGutter": activeLineGutter,
  };
  if (settings.caret) {
    rules[".cm-content"] = { caretColor: settings.caret };
    rules[".cm-cursor, .cm-dropCursor"] = { borderLeftColor: settings.caret };
  }
  if (settings.lineHighlight)
    rules[".cm-activeLine"] = { backgroundColor: settings.lineHighlight };
  if (settings.selection)
    rules[
      "&.cm-focused .cm-selectionBackground, & .cm-line::selection, & .cm-selectionLayer .cm-selectionBackground, .cm-content ::selection"
    ] = { background: `${settings.selection} !important` };
  if (settings.selectionMatch)
    rules["& .cm-selectionMatch"] = {
      backgroundColor: settings.selectionMatch,
    };

  return [
    EditorView.theme(rules, { dark: mode === "dark" }),
    syntaxHighlighting(HighlightStyle.define(styles)),
  ];
}

const extensions = new Map<ThemeId, Extension>();

function paletteExtension(definition: ThemeDefinition) {
  const { foreground, background, caret, syntax } = definition.settings;
  const muted = `color-mix(in srgb, ${foreground} 78%, ${background})`;
  return createThemeExtension(
    {
      ...definition,
      settings: {
        ...definition.settings,
        gutterBackground: background,
        gutterForeground: muted,
        lineHighlight: `color-mix(in srgb, ${foreground} 5%, ${background})`,
        selection: `color-mix(in srgb, ${caret} 25%, ${background})`,
      },
    },
    [
      {
        tag: [t.keyword, t.typeName, t.tagName, t.heading, t.link],
        color: syntax,
      },
      {
        tag: t.string,
        color: definition.settings.string ?? caret,
      },
      { tag: t.number, color: definition.settings.number ?? caret },
      {
        tag: [t.atom, t.variableName, t.meta],
        color: caret,
      },
      { tag: [t.comment, t.bracket], color: muted },
      { tag: t.strong, fontWeight: "bold" },
      { tag: t.emphasis, fontStyle: "italic" },
      { tag: t.invalid, textDecoration: "underline wavy" },
    ],
  );
}

export function themeExtension(id: ThemeId): Extension {
  let extension = extensions.get(id);
  if (!extension) {
    extension = Object.hasOwn(classicExtensions, id)
      ? classicExtensions[id as ClassicThemeId]
      : paletteExtension(catalogTheme(id));
    extensions.set(id, extension);
  }
  return extension;
}

const editorThemes = new WeakMap<ReturnType<typeof resolveTheme>, Extension>();

/** The editor's look for an app theme. The same theme gives the same value. */
export function editorTheme(theme: ReturnType<typeof resolveTheme>): Extension {
  let extension = editorThemes.get(theme);
  if (!extension) {
    extension = createEditorTheme(theme);
    editorThemes.set(theme, extension);
  }
  return extension;
}

function createEditorTheme(theme: ReturnType<typeof resolveTheme>): Extension {
  return [
    isThemeId(theme.id) ? themeExtension(theme.id) : paletteExtension(theme),
    EditorView.theme({
      "&.cm-focused": { outline: "none" },
      ".cm-panels, .cm-tooltip": {
        backgroundColor: theme.variables["--popover"],
        color: theme.variables["--foreground"],
        borderColor: theme.variables["--border"],
      },
    }),
  ];
}
