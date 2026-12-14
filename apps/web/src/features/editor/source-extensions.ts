import {
  acceptCompletion,
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
} from "@codemirror/autocomplete";
import { indentLess, indentMore } from "@codemirror/commands";
import { json } from "@codemirror/lang-json";
import { markdown } from "@codemirror/lang-markdown";
import {
  foldGutter,
  foldKeymap,
  indentOnInput,
  indentUnit,
} from "@codemirror/language";
import { Prec } from "@codemirror/state";
import {
  EditorView,
  placeholder,
  keymap,
  type Command,
} from "@codemirror/view";
import { languageForFilename } from "@texfolia/codemirror-lang-latex";
import { CONFIG_FILENAME } from "@texfolia/latex";

import type { FileProfile } from "./file-profile";
import { tomlLanguage, configCompletion } from "./toml";

const tab: Command = (view) => {
  const { state } = view;
  if (state.readOnly) return false;
  if (acceptCompletion(view)) return true;
  if (state.selection.ranges.some((range) => !range.empty))
    return indentMore(view);
  view.dispatch(state.replaceSelection(state.facet(indentUnit)), {
    scrollIntoView: true,
    userEvent: "input.indent",
  });
  return true;
};

export function sourceExtensions(
  path: string,
  profile: FileProfile,
  format: Command,
) {
  const language =
    profile.language === "markdown"
      ? markdown()
      : profile.language === "toml"
        ? tomlLanguage
        : profile.language === "json"
          ? json()
          : languageForFilename(path, {
              enableAutocomplete: profile.completion,
            });
  return {
    language: language ?? [],
    extensions: [
      EditorView.theme({
        "&": { height: "100%" },
        ".cm-scroller": {
          overflow: "auto",
          fontFamily: "var(--ui-font-mono)",
          lineHeight: "1.6",
        },
        ".cm-content": { paddingBlock: "12px" },
        ".cm-gutters": {
          paddingLeft: "6px",
          border: "none",
          backgroundColor: "var(--background)",
          color: "var(--muted-foreground)",
        },
        ".cm-line": { paddingInline: "8px 12px" },
      }),
      ...(path === CONFIG_FILENAME
        ? [
            tomlLanguage.data.of({ autocomplete: configCompletion }),
            placeholder("Type [ to choose a Texfolia settings section"),
          ]
        : []),
      keymap.of([{ key: "Tab", run: tab, shift: indentLess }]),
      ...(language
        ? [
            foldGutter(),
            indentOnInput(),
            closeBrackets(),
            keymap.of([...closeBracketsKeymap, ...foldKeymap]),
          ]
        : []),
      ...(profile.completion ? [autocompletion({ interactionDelay: 0 })] : []),
      ...(profile.latex
        ? [Prec.high(keymap.of([{ key: "Alt-Shift-f", run: format }]))]
        : []),
    ],
  };
}
