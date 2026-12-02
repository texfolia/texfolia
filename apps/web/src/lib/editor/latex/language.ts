import type { CompletionSource } from "@codemirror/autocomplete";
import { ensureSyntaxTree } from "@codemirror/language";
import { type Action, type Diagnostic, linter } from "@codemirror/lint";
import {
  type EditorState,
  type Extension,
  StateEffect,
} from "@codemirror/state";
import {
  isLatexFilename,
  languageForFilename,
  toCodeMirrorDiagnostic,
} from "@texfolia/codemirror-lang-latex";
import { fixEdits, type LintConfig } from "@texfolia/latex";
import { lint } from "@texfolia/lint";

import type { LatexProblem } from "./analysis";

export const projectProblemsChanged = StateEffect.define<void>();

/** Lint rule levels, as in texfolia.toml's `[lint.rules]`. */
export type LintRules = LintConfig["rules"];

export type FixWithAi = (problem: { line: number; message: string }) => void;

export type EditorLanguageOptions = {
  filename: string;
  completion?: CompletionSource;
  getProblems: () => readonly LatexProblem[];
  /** The project's lint rule levels, read on each lint. */
  getLintRules?: () => LintRules;
  publishSyntax: (problems: LatexProblem[]) => void;
  /** Offered as a quick fix for undefined citation keys. */
  addReference?: (key: string) => void;
  /** Offered as a quick fix for errors and warnings. */
  fixWithAi?: FixWithAi;
};

export function editorLanguage({
  filename,
  completion,
  getProblems,
  getLintRules,
  publishSyntax,
  addReference,
  fixWithAi,
}: EditorLanguageOptions): Extension[] {
  const isLatex = isLatexFilename(filename);
  const support = languageForFilename(filename, {
    enableAutocomplete: true,
    enableLinting: false,
  });

  return [
    ...(support
      ? [
          support,
          ...(isLatex && completion
            ? [support.language.data.of({ autocomplete: completion })]
            : []),
        ]
      : []),
    linter(
      (view) => {
        const lintDiagnostics = isLatex
          ? editorLintDiagnostics(view.state, getLintRules?.(), fixWithAi)
          : [];
        publishSyntax(
          lintDiagnostics.map(({ from, to, message, severity }) => ({
            path: filename,
            line: view.state.doc.lineAt(from).number,
            range: { from, to },
            message,
            severity: severity === "hint" ? "info" : severity,
          })),
        );
        return [
          ...lintDiagnostics,
          ...projectDiagnostics(
            view.state,
            getProblems(),
            addReference,
            fixWithAi,
          ),
        ];
      },
      {
        needsRefresh: (update) =>
          update.transactions.some((transaction) =>
            transaction.effects.some((effect) =>
              effect.is(projectProblemsChanged),
            ),
          ),
      },
    ),
  ];
}

/**
 * The lint problems of a LaTeX document as editor diagnostics, using the
 * editor's syntax tree when it covers the document. In an editable document
 * a problem's fixes are its actions, or else "Fix with AI" is. When several
 * problems have safe fixes, each of them also offers "Fix all", which applies
 * every safe fix in the document as one change.
 */
export function editorLintDiagnostics(
  state: EditorState,
  rules: LintRules,
  fixWithAi?: FixWithAi,
): Diagnostic[] {
  const lintState = (current: EditorState) => {
    const tree = ensureSyntaxTree(current, current.doc.length, 500);
    return lint(current.doc.toString(), {
      ...(tree?.topNode.name === "Document" && { tree }),
      rules,
    });
  };
  const problems = lintState(state);
  const editable = !state.readOnly;
  const isSafe = (problem: (typeof problems)[number]) =>
    !!problem.fixes?.some((fix) => fix.safe);
  const safeCount = problems.filter(isSafe).length;
  const fixAll: Action = {
    name: `Fix all (${safeCount})`,
    // Lints the document as it is now, in case it changed since.
    apply(view) {
      const text = view.state.doc.toString();
      const { edits } = fixEdits(text, lintState(view.state));
      if (!edits.length) return;
      view.dispatch({
        changes: edits.map(({ from, to, text: insert }) => ({
          from,
          to,
          insert,
        })),
        userEvent: "input.fix",
      });
    },
  };

  return problems.map((problem) => {
    const { actions, ...diagnostic } = toCodeMirrorDiagnostic(state, problem);
    return {
      ...diagnostic,
      actions: !editable
        ? []
        : actions?.length
          ? [...actions, ...(safeCount > 1 && isSafe(problem) ? [fixAll] : [])]
          : diagnostic.severity !== "hint"
            ? fixActions(diagnostic, fixWithAi)
            : [],
    };
  });
}

function fixActions(
  { severity, message }: Pick<Diagnostic, "severity" | "message">,
  fixWithAi: FixWithAi | undefined,
): Action[] {
  if (!fixWithAi || severity === "info") return [];
  return [
    {
      name: "Fix with AI",
      apply: (view, from) =>
        fixWithAi({ line: view.state.doc.lineAt(from).number, message }),
    },
  ];
}

function citationActions(
  { key, suggestions }: NonNullable<LatexProblem["citation"]>,
  addReference?: (key: string) => void,
): Action[] {
  const actions: Action[] = suggestions.map((suggestion) => ({
    name: `Use “${suggestion}”`,
    apply(view, from, to) {
      if (view.state.sliceDoc(from, to) === key)
        view.dispatch({ changes: { from, to, insert: suggestion } });
    },
  }));
  if (addReference)
    actions.push({ name: "Add reference…", apply: () => addReference(key) });
  return actions;
}

export function projectDiagnostics(
  state: EditorState,
  problems: readonly LatexProblem[],
  addReference?: (key: string) => void,
  fixWithAi?: FixWithAi,
): Diagnostic[] {
  const doc = state.doc;
  const editable = !state.readOnly;
  const actionsOf = ({
    citation,
    ...problem
  }: Pick<LatexProblem, "severity" | "message" | "citation">) => {
    const actions = editable
      ? [
          ...(citation ? citationActions(citation, addReference) : []),
          ...fixActions(problem, fixWithAi),
        ]
      : [];
    return actions.length ? { actions } : {};
  };
  return problems.flatMap(({ line, range, severity, message, citation }) => {
    if (
      range &&
      range.from >= 0 &&
      range.from <= range.to &&
      range.to <= doc.length
    )
      return [
        {
          ...range,
          severity,
          message,
          ...actionsOf({ severity, message, citation }),
        },
      ];
    if (range || line < 1 || line > doc.lines) return [];
    const { from, to } = doc.line(line);
    return [
      {
        from,
        to,
        severity,
        message,
        ...actionsOf({ severity, message }),
      },
    ];
  });
}
