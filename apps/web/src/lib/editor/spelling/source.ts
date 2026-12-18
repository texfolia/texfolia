import { Compartment } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import type { SpellingConfig } from "@texfolia/latex";

import { resolveSpelling } from "~/lib/settings/settings-catalog";
import type { AccountSettingsStore } from "~/lib/settings/settings.functions";
import {
  addPersonalWord,
  personalDictionaryHas,
} from "~/lib/settings/settings.schema";

export function sourceSpelling(
  preferences: AccountSettingsStore,
  onError: (message: string) => void,
) {
  const compartment = new Compartment();
  let active: ReturnType<typeof resolveSpelling> | undefined;
  let words = preferences.get().spelling.words;
  let dictionary = new Set(words);
  let notify: (() => void) | undefined;

  function addWord(word: string) {
    const current = preferences.get();
    const words = addPersonalWord(current.spelling.words, word);
    void preferences.save({
      ...current,
      spelling: { ...current.spelling, words },
    });
  }

  async function update(
    editor: EditorView,
    project: SpellingConfig | undefined,
  ) {
    const spelling = preferences.get().spelling;
    const next = resolveSpelling(project, spelling);
    const changed = words !== spelling.words;
    if (changed) {
      words = spelling.words;
      dictionary = new Set(words);
    }
    if (active?.language === next.language && active.grammar === next.grammar) {
      if (changed) notify?.();
      return;
    }
    active = next;
    notify = undefined;
    const { language, grammar } = next;
    if (language === "off") {
      editor.dispatch({ effects: compartment.reconfigure([]) });
      return;
    }
    try {
      const [
        { browserProseChecker },
        { personalDictionaryChanged, spellcheck },
      ] = await Promise.all([import("./checker"), import("./editor")]);
      if (active !== next) return;
      notify = () =>
        editor.dispatch({ effects: personalDictionaryChanged.of() });
      const extension = spellcheck({
        language,
        grammar,
        checker: browserProseChecker(),
        isKnown: (word) => personalDictionaryHas(dictionary, word),
        addWord,
        onError,
      });
      editor.dispatch({ effects: compartment.reconfigure(extension) });
    } catch {
      if (active === next) {
        active = undefined;
        onError("Could not load spell checking.");
      }
    }
  }
  return {
    extension: compartment.of([]),
    update,
    destroy() {
      active = undefined;
      notify = undefined;
    },
  };
}
