import { Compartment, type Extension } from "@codemirror/state";
import { ViewPlugin } from "@codemirror/view";
import { languageForFilename } from "@texfolia/codemirror-lang-latex";

import { fileProfile } from "./file-profile.ts";

/** Few projects open one of these, and their grammars are large. */
const loadedOnUse = new Set(["markdown", "json", "toml"]);
let others: typeof import("./source-extensions.ts") | undefined;

/** A file's language. One that has to load is added to the editor after that. */
export function sourceLanguage(path: string): Extension {
  const profile = fileProfile(path);
  if (!loadedOnUse.has(profile.language))
    return (
      languageForFilename(path, { enableAutocomplete: profile.completion }) ??
      []
    );
  if (others) return others.sourceExtensions(path, profile).language;

  const language = new Compartment();
  return [
    language.of([]),
    ViewPlugin.define((view) => {
      void import("./source-extensions.ts").then(
        (loaded) => {
          others = loaded;
          const extension = loaded.sourceExtensions(path, profile).language;
          view.dispatch({ effects: language.reconfigure(extension) });
        },
        () => {}, // The text can be edited without its colors.
      );
      return {};
    }),
  ];
}
