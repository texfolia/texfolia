import {
  HighlightStyle,
  syntaxHighlighting,
  type TagStyle,
} from "@codemirror/language";
import type { Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { tags, type Tag } from "@lezer/highlight";
import { latexTags } from "@texfolia/codemirror-lang-latex";

import { roleList, type TagName } from "./roles";
import type { ResolvedTheme } from "./themes";

function lezerTag(name: TagName): Tag {
  return name.startsWith("latex.")
    ? latexTags[name.slice("latex.".length) as keyof typeof latexTags]
    : (tags[name as keyof typeof tags] as Tag);
}

const syntaxRoles = roleList.filter((role) => role.tags);

function createEditorTheme({ mode, colors }: ResolvedTheme): Extension {
  const selection = { background: `${colors.selection} !important` };
  const styles: TagStyle[] = [
    ...syntaxRoles.map((role) => ({
      tag: role.tags!.map(lezerTag),
      color: colors[role.key],
      ...role.style,
    })),
    { tag: tags.strong, fontWeight: "bold" },
    { tag: tags.emphasis, fontStyle: "italic" },
    { tag: tags.strikethrough, textDecoration: "line-through" },
    { tag: tags.invalid, color: colors.danger },
  ];
  return [
    EditorView.theme(
      {
        "&": { backgroundColor: colors.background, color: colors.foreground },
        "&.cm-focused": { outline: "none" },
        ".cm-content": { caretColor: colors.caret },
        ".cm-cursor, .cm-dropCursor": { borderLeftColor: colors.caret },
        "&.cm-focused .cm-selectionBackground, & .cm-line::selection, & .cm-selectionLayer .cm-selectionBackground, .cm-content ::selection":
          selection,
        "& .cm-selectionMatch": { backgroundColor: colors.selectionMatch },
        ".cm-activeLine": { backgroundColor: colors.activeLine },
        ".cm-gutters": {
          backgroundColor: colors.gutterBackground,
          color: colors.gutterForeground,
          borderRightColor: colors.border,
        },
        ".cm-activeLineGutter": {
          backgroundColor: colors.activeLine,
          color: colors.gutterActiveForeground,
        },
        ".cm-panels, .cm-tooltip": {
          backgroundColor: colors.surface,
          color: colors.foreground,
          borderColor: colors.border,
        },
      },
      { dark: mode === "dark" },
    ),
    syntaxHighlighting(HighlightStyle.define(styles)),
  ];
}

const editorThemes = new WeakMap<ResolvedTheme, Extension>();

/** The editor's look for a theme. The same theme gives the same value. */
export function editorTheme(theme: ResolvedTheme): Extension {
  let extension = editorThemes.get(theme);
  if (!extension) {
    extension = createEditorTheme(theme);
    editorThemes.set(theme, extension);
  }
  return extension;
}
