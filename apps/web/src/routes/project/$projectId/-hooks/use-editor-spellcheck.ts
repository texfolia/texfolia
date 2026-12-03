import type { ReactCodeMirrorRef } from "@uiw/react-codemirror";
import { type RefObject, useEffect, useMemo, useRef, useState } from "react";

import { browserProseChecker } from "#/lib/editor/spelling/checker";
import {
  personalDictionaryChanged,
  spellcheck,
} from "#/lib/editor/spelling/editor";
import type { SpellingSettings } from "#/lib/editor/spelling/languages";
import { personalDictionaryHas } from "#/lib/settings/settings.schema";

/**
 * Configures LaTeX prose spelling and grammar checking with Harper and
 * refreshes diagnostics whenever the user's personal dictionary changes.
 */
export function useEditorSpellcheck({
  editor,
  filename,
  words,
  spelling,
  addWord,
}: {
  editor: RefObject<ReactCodeMirrorRef | null>;
  filename: string;
  words: readonly string[];
  spelling: SpellingSettings | undefined;
  addWord: (word: string) => Promise<void> | void;
}) {
  const [spellingError, setSpellingError] = useState("");
  // Packages and classes are code, so only documents are checked.
  const language =
    /\.(?:tex|ltx)$/i.test(filename) && spelling && spelling.language !== "off"
      ? spelling.language
      : undefined;
  const grammar = spelling?.grammar ?? true;

  const personalWords = useMemo(() => new Set(words), [words]);
  const personalWordsRef = useRef(personalWords);
  personalWordsRef.current = personalWords;
  const addWordRef = useRef(addWord);
  addWordRef.current = addWord;

  const spellingExtension = useMemo(
    () =>
      language
        ? spellcheck({
            language,
            grammar,
            checker: browserProseChecker(),
            isKnown: (word) =>
              personalDictionaryHas(personalWordsRef.current, word),
            // The personal dictionary belongs to the user, so viewers can add.
            addWord: (word) => void addWordRef.current(word),
            onError: setSpellingError,
          })
        : [],
    [language, grammar],
  );

  useEffect(() => {
    setSpellingError("");
  }, [spellingExtension]);

  useEffect(() => {
    editor.current?.view?.dispatch({
      effects: personalDictionaryChanged.of(),
    });
  }, [editor, personalWords]);

  return { spellingExtension, spellingError };
}
