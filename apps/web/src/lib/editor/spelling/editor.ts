import { type Diagnostic, forEachDiagnostic, linter } from "@codemirror/lint";
import { EditorView, StateEffect, ViewPlugin } from "@uiw/react-codemirror";

import type {
  ProseChecker,
  ProseSuggestion,
  SourceProseDiagnostic,
} from "./checker";
import { type SpellingDialect, spellingLanguageLabels } from "./languages";

/** Dispatch after the personal dictionary changes to check again. */
export const personalDictionaryChanged = StateEffect.define<void>();
// Runs checked in the background have results, so the linter runs again.
const proseChecked = StateEffect.define<void>();

export type SpellcheckOptions = {
  language: SpellingDialect;
  /** Whether grammar lints are shown as well as spelling. */
  grammar: boolean;
  checker: ProseChecker;
  /** Whether the personal dictionary accepts a word. */
  isKnown: (word: string) => boolean;
  /** Adds a word to the personal dictionary; omitted for read-only editors. */
  addWord?: (word: string) => void;
  /** Called with a message when Harper fails to load. */
  onError?: (message: string) => void;
};

const spellingKinds = new Set(["Spelling", "Typo"]);
let nextDocId = 1;

type CachedResult = {
  text: string;
  complete: boolean;
  diagnostics: SourceProseDiagnostic[];
};

/**
 * Checks the prose of a LaTeX file for spelling and grammar with Harper. Prose
 * extraction (`ProseDocument` + `proseRuns`) and Harper linting both run inside
 * `harper.worker.ts`; the main thread only receives source-mapped diagnostics
 * and filters them against the personal dictionary.
 */
export function spellcheck(options: SpellcheckOptions) {
  const { language, grammar, checker } = options;
  const label = spellingLanguageLabels[language];
  const docIds = new WeakMap<EditorView, number>();
  const cached = new WeakMap<EditorView, CachedResult>();
  const passes = new WeakMap<EditorView, AbortController>();

  function docIdOf(view: EditorView) {
    let id = docIds.get(view);
    if (id === undefined) {
      id = nextDocId++;
      docIds.set(view, id);
    }
    return id;
  }

  return [
    ViewPlugin.define((view) => ({
      destroy() {
        passes.get(view)?.abort();
        const id = docIds.get(view);
        if (id !== undefined) checker.closeDocument(id);
      },
    })),
    linter(
      async (view) => {
        const text = view.state.doc.toString();
        const prev = cached.get(view);
        // Fast path: personal dictionary update or background completion on
        // unchanged text — re-filter cached source diagnostics with zero work.
        if (prev && prev.text === text && prev.complete) {
          return toCodeMirrorDiagnostics(prev.diagnostics);
        }

        passes.get(view)?.abort();
        const pass = new AbortController();
        passes.set(view, pass);
        const docId = docIdOf(view);
        const { from: viewportFrom, to: viewportTo } = view.viewport;
        const textChanged = !prev || prev.text !== text;

        let result: {
          diagnostics: SourceProseDiagnostic[];
          hasMore: boolean;
        };
        try {
          result = await checker.checkDocument({
            docId,
            language,
            grammar,
            text: textChanged ? text : undefined,
            viewportFrom,
            viewportTo,
            urgentOnly: true,
            signal: pass.signal,
          });
        } catch (cause) {
          report(cause);
          return [];
        }

        cached.set(view, {
          text,
          complete: !result.hasMore,
          diagnostics: result.diagnostics,
        });

        if (result.hasMore) {
          checker
            .checkDocument({
              docId,
              language,
              grammar,
              viewportFrom,
              viewportTo,
              urgentOnly: false,
              signal: pass.signal,
            })
            .then((full) => {
              if (passes.get(view) === pass && view.dom.isConnected) {
                cached.set(view, {
                  text,
                  complete: true,
                  diagnostics: full.diagnostics,
                });
                view.dispatch({ effects: proseChecked.of() });
              }
            }, report);
        }

        return toCodeMirrorDiagnostics(result.diagnostics);
      },
      {
        delay: 500,
        needsRefresh: (update) =>
          update.transactions.some((transaction) =>
            transaction.effects.some(
              (effect) =>
                effect.is(personalDictionaryChanged) || effect.is(proseChecked),
            ),
          ),
      },
    ),
    EditorView.baseTheme({
      ".cm-lintRange.cm-spelling, .cm-lintRange.cm-grammar": {
        backgroundImage: "none",
        textDecoration: "underline wavy",
        textDecorationThickness: "1px",
        textUnderlineOffset: "3px",
        textDecorationSkipInk: "none",
      },
      ".cm-lintRange.cm-spelling": {
        textDecorationColor: "var(--destructive, #d33)",
      },
      ".cm-lintRange.cm-grammar": {
        textDecorationColor: "var(--info, #0969da)",
      },
      ".cm-spellingSuggestions": {
        display: "flex",
        flexWrap: "wrap",
        gap: "4px",
        marginTop: "4px",
      },
    }),
  ];

  function report(cause: unknown) {
    options.onError?.(
      `Spelling and grammar checking is unavailable: ${cause instanceof Error ? cause.message : "Harper could not be loaded."}`,
    );
  }

  function toCodeMirrorDiagnostics(
    items: readonly SourceProseDiagnostic[],
  ): Diagnostic[] {
    const diagnostics: Diagnostic[] = [];
    for (const item of items) {
      const spelling = spellingKinds.has(item.kind);
      if (!spelling && !grammar) continue;
      if (spelling && options.isKnown(item.problem)) continue;
      const { from, to, problem, suggestions } = item;
      const result: Diagnostic = {
        from,
        to,
        severity: "info",
        markClass: spelling ? "cm-spelling" : "cm-grammar",
        source: spelling ? "Spelling" : "Grammar",
        message:
          item.kind === "Spelling"
            ? `“${problem}” is not in the ${label} dictionary.`
            : item.message,
        renderMessage: (target) => {
          const root = document.createElement("div");
          root.appendChild(document.createTextNode(result.message));
          if (target.state.readOnly || !suggestions.length) return root;
          const list = document.createElement("div");
          list.className = "cm-spellingSuggestions";
          list.setAttribute(
            "aria-label",
            spelling ? "Spelling suggestions" : "Suggestions",
          );
          for (const suggestion of suggestions) {
            const button = document.createElement("button");
            button.type = "button";
            button.className = "cm-diagnosticAction";
            button.textContent = suggestionLabel(suggestion, problem);
            // Keep editor focus so the tooltip stays open until the click.
            button.addEventListener("mousedown", (event) =>
              event.preventDefault(),
            );
            button.addEventListener("click", () =>
              apply(target, result, suggestion),
            );
            list.appendChild(button);
          }
          root.appendChild(list);
          return root;
        },
        actions:
          options.addWord && item.kind === "Spelling"
            ? [
                {
                  name: "Add to dictionary",
                  apply: () => options.addWord?.(problem),
                },
              ]
            : [],
      };
      diagnostics.push(result);
    }
    return diagnostics;
  }
}

function suggestionLabel(suggestion: ProseSuggestion, problem: string) {
  if (suggestion.kind === "remove") return `Remove “${problem}”`;
  if (suggestion.kind === "insert") return `Insert “${suggestion.text}”`;
  return suggestion.text || `Remove “${problem}”`;
}

/** Applies a suggestion to a diagnostic's current range, which moves as the document changes. */
function apply(
  view: EditorView,
  target: Diagnostic,
  suggestion: ProseSuggestion,
) {
  let range: { from: number; to: number } | undefined;
  forEachDiagnostic(view.state, (diagnostic, from, to) => {
    if (diagnostic === target) range = { from, to };
  });
  if (!range || view.state.readOnly) return;
  const insert = suggestion.kind === "remove" ? "" : suggestion.text;
  const from = suggestion.kind === "insert" ? range.to : range.from;
  const { to } = range;
  view.dispatch({
    changes: { from, to, insert },
    selection: { anchor: from + insert.length },
    userEvent: "input.complete",
  });
  view.focus();
}
