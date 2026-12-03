import { type Diagnostic, forEachDiagnostic, linter } from "@codemirror/lint";
import {
  ProseDocument,
  type ProseRun,
  proseRuns,
  proseRunSource,
} from "@texfolia/latex-prose";
import { EditorView, StateEffect } from "@uiw/react-codemirror";

import type { ProseChecker, ProseLint, ProseSuggestion } from "./checker";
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

const maxSuggestions = 5;
// Runs this far around the visible text are checked before the rest.
const urgentMargin = 4_000;
const spellingKinds = new Set(["Spelling", "Typo"]);

/** Whether a flagged word is worth reporting: acronyms and numbers aren't. */
function checkable(word: string) {
  if (word.length < 2 || /\p{N}|\\/u.test(word)) return false;
  return word !== word.toUpperCase() || word === word.toLowerCase();
}

/** Whether `from, to` overlaps a placeholder, or touches one if `near`. */
function nearPlaceholder(
  run: ProseRun,
  from: number,
  to: number,
  near: boolean,
) {
  const margin = near ? 1 : 0;
  const list = run.placeholders;
  for (let i = 0; i < list.length; i += 2)
    if (
      from < (list[i + 1] as number) + margin &&
      to + margin > (list[i] as number)
    )
      return true;
  return false;
}

/**
 * Checks the prose of a LaTeX file for spelling and grammar with Harper. The
 * prose comes from `@texfolia/latex-prose` as runs (paragraphs, headings,
 * captions, list items) of plain text, and each lint maps back to the source.
 * Runs on screen are checked first; the rest follow in the background. Lints
 * stay in the editor and are not reported to the Problems panel.
 */
export function spellcheck(options: SpellcheckOptions) {
  const { language, checker } = options;
  const label = spellingLanguageLabels[language];
  // Each editor's prose, which updates parse again only what changed.
  const documents = new WeakMap<EditorView, ProseDocument>();
  const passes = new WeakMap<EditorView, AbortController>();
  return [
    linter(
      async (view) => {
        passes.get(view)?.abort();
        const pass = new AbortController();
        passes.set(view, pass);
        const text = view.state.doc.toString();
        let prose = documents.get(view);
        if (prose) prose.setText(text);
        else {
          prose = new ProseDocument(text, { mode: "check" });
          documents.set(view, prose);
        }
        const runs = proseRuns(prose);
        const { from: top, to: bottom } = view.viewport;
        const onScreen: string[] = [];
        const offScreen: string[] = [];
        for (const run of runs) {
          if (checker.cached(language, run.text)) continue;
          const from = run.map[1] as number;
          const to = run.map[run.map.length - 2] as number;
          (to >= top - urgentMargin && from <= bottom + urgentMargin
            ? onScreen
            : offScreen
          ).push(run.text);
        }
        try {
          await checker.lint(language, onScreen, {
            urgent: true,
            signal: pass.signal,
          });
        } catch (cause) {
          report(cause);
          return [];
        }
        if (offScreen.length)
          checker
            .lint(language, offScreen, { signal: pass.signal })
            .then(() => {
              if (passes.get(view) === pass && view.dom.isConnected)
                view.dispatch({ effects: proseChecked.of() });
            }, report);
        const diagnostics: Diagnostic[] = [];
        for (const run of runs) {
          const lints = checker.cached(language, run.text);
          if (lints)
            for (const lint of lints) {
              const result = diagnostic(text, run, lint);
              if (result) diagnostics.push(result);
            }
        }
        return diagnostics;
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

  function diagnostic(
    source: string,
    run: ProseRun,
    lint: ProseLint,
  ): Diagnostic | undefined {
    const spelling = spellingKinds.has(lint.kind);
    if (!spelling && !options.grammar) return undefined;
    // Placeholders stand for math and citations, whose words Harper can't
    // see, so it can't judge them or, except for spelling, what's next to them.
    if (nearPlaceholder(run, lint.from, lint.to, !spelling)) return undefined;
    // A list item, table cell or the text after a footnote may start in
    // lowercase.
    if (run.continued && lint.from === 0 && lint.kind === "Capitalization")
      return undefined;
    const problem = run.text.slice(lint.from, lint.to);
    if (spelling && (!checkable(problem) || options.isKnown(problem)))
      return undefined;
    const { from, to } = proseRunSource(run, lint.from, lint.to);
    if (to <= from && lint.to > lint.from) return undefined;
    // Fixes apply only where the source reads exactly as the run.
    const exact = source.slice(from, to) === problem;
    const message = lint.message.replace(/`([^`]*)`/g, "“$1”");
    const suggestions = exact ? lint.suggestions.slice(0, maxSuggestions) : [];
    const result: Diagnostic = {
      from,
      to,
      severity: "info",
      markClass: spelling ? "cm-spelling" : "cm-grammar",
      source: spelling ? "Spelling" : "Grammar",
      message:
        lint.kind === "Spelling"
          ? `“${problem}” is not in the ${label} dictionary.`
          : message,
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
        options.addWord && lint.kind === "Spelling"
          ? [
              {
                name: "Add to dictionary",
                apply: () => options.addWord?.(problem),
              },
            ]
          : [],
    };
    return result;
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
