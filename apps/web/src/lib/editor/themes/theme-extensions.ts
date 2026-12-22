import {
  HighlightStyle,
  syntaxHighlighting,
  type TagStyle,
} from "@codemirror/language";
import type { Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { type Tag, tags } from "@lezer/highlight";
import { latexTags } from "@texfolia/codemirror-lang-latex";

import { mix, withAlpha } from "./color";
import { roleList, type TagName } from "./roles";
import type { ResolvedTheme } from "./themes";

function lezerTag(name: TagName): Tag {
  return name.startsWith("latex.")
    ? latexTags[name.slice("latex.".length) as keyof typeof latexTags]
    : (tags[name as keyof typeof tags] as Tag);
}

const syntaxRoles = roleList.filter((role) => role.tags);

function createEditorTheme({ mode, colors }: ResolvedTheme): Extension {
  const selectionBg = mix(
    colors.primary,
    colors.background,
    mode === "dark" ? 0.3 : 0.18,
  );
  const selection = { background: `${selectionBg} !important` };
  const styles: TagStyle[] = [
    ...syntaxRoles.map((role) => ({
      tag: role.tags!.map(lezerTag),
      color: colors[role.key],
    })),
    { tag: tags.heading, color: colors.keyword, fontWeight: "bold" },
    {
      tag: [tags.link, tags.url],
      color: colors.primary,
      textDecoration: "underline",
    },
    { tag: tags.strong, fontWeight: "bold" },
    { tag: tags.emphasis, fontStyle: "italic" },
    { tag: tags.strikethrough, textDecoration: "line-through" },
    { tag: tags.invalid, color: colors.destructive },
  ];
  return [
    EditorView.theme(
      {
        "&": { backgroundColor: colors.background, color: colors.foreground },
        "&.cm-focused": { outline: "none" },
        ".cm-content": { caretColor: colors.primary },
        ".cm-cursor, .cm-dropCursor": { borderLeftColor: colors.primary },
        "&.cm-focused .cm-selectionBackground, & .cm-line::selection, & .cm-selectionLayer .cm-selectionBackground, .cm-content ::selection":
          selection,
        "& .cm-selectionMatch": {
          backgroundColor: withAlpha(selectionBg, 0.5),
        },
        ".cm-activeLine": { backgroundColor: colors.muted },
        ".cm-gutters": {
          backgroundColor: colors.background,
          color: colors.mutedForeground,
          borderRightColor: colors.border,
        },
        ".cm-activeLineGutter": {
          backgroundColor: colors.muted,
          color: colors.foreground,
        },
        ".cm-panels": {
          backgroundColor: colors.muted,
          color: colors.foreground,
          borderColor: colors.border,
        },
        "& .cm-tooltip": {
          backgroundColor: "var(--popover)",
          color: "var(--popover-foreground)",
          borderColor: "var(--border)",
          borderRadius: "var(--radius-md)",
          boxShadow: "var(--shadow-md)",
        },
        "& .cm-tooltip-autocomplete > ul > li[aria-selected]": {
          backgroundColor: "var(--accent)",
          color: "var(--accent-foreground)",
        },
        ".cm-completionDetail": { color: "inherit" },
        "& .cm-tooltip-arrow:before": { borderTopColor: "var(--border)" },
        "& .cm-tooltip-arrow:after": { borderTopColor: "var(--popover)" },
        "& .cm-tooltip-above .cm-tooltip-arrow:before": {
          borderTopColor: "var(--border)",
        },
        "& .cm-tooltip-below .cm-tooltip-arrow:before": {
          borderBottomColor: "var(--border)",
        },
        "& .cm-tooltip-below .cm-tooltip-arrow:after": {
          borderBottomColor: "var(--popover)",
        },
      },
      { dark: mode === "dark" },
    ),
    syntaxHighlighting(HighlightStyle.define(styles)),
  ];
}

const editorThemes = new WeakMap<ResolvedTheme, Extension>();

export function editorTheme(theme: ResolvedTheme): Extension {
  let extension = editorThemes.get(theme);
  if (!extension) {
    extension = createEditorTheme(theme);
    editorThemes.set(theme, extension);
  }
  return extension;
}
