import type { CompletionSource } from "@codemirror/autocomplete";
import { ensureSyntaxTree } from "@codemirror/language";
import { type Action, type Diagnostic, linter } from "@codemirror/lint";
import {
  type EditorState,
  type Extension,
  StateEffect,
  type Text,
} from "@codemirror/state";
import {
  isLatexFilename,
  languageForFilename,
  toCodeMirrorDiagnostic,
} from "@texfolia/codemirror-lang-latex";
import {
  type Diagnostic as LatexDiagnostic,
  fixEdits,
  type LintConfig,
} from "@texfolia/latex";
import {
  type FileDiagnostic,
  unknownCitationKey,
} from "@texfolia/latex-analysis";
import { lint } from "@texfolia/lint";

export const projectProblemsChanged = StateEffect.define<void>();

/** Lint rule levels, as in texfolia.toml's `[lint.rules]`. */
export type LintRules = LintConfig["rules"];

export type FixWithAi = (problem: { line: number; message: string }) => void;

export type EditorLanguageOptions = {
  filename: string;
  completion?: CompletionSource;
  /** The project's problems in this file, from analysis and compiles. */
  getProblems: () => readonly FileDiagnostic[];
  /** The project's lint rule levels, read on each lint. */
  getLintRules?: () => LintRules;
  /** Receives the file's lint problems after each lint. */
  publishSyntax: (problems: FileDiagnostic[]) => void;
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
        const rules = getLintRules?.();
        const problems = isLatex ? lintDocument(view.state, rules) : [];
        publishSyntax(
          problems.map((problem) => ({ ...problem, path: filename })),
        );
        return [
          ...lintActions(view.state, problems, rules, fixWithAi),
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
  return lintActions(state, lintDocument(state, rules), rules, fixWithAi);
}

function lintDocument(state: EditorState, rules: LintRules) {
  const tree = ensureSyntaxTree(state, state.doc.length, 500);
  return lint(state.doc.toString(), {
    ...(tree?.topNode.name === "Document" && { tree }),
    rules,
  });
}

function lintActions(
  state: EditorState,
  problems: readonly LatexDiagnostic[],
  rules: LintRules,
  fixWithAi: FixWithAi | undefined,
): Diagnostic[] {
  const editable = !state.readOnly;
  const isSafe = (problem: LatexDiagnostic) =>
    !!problem.fixes?.some((fix) => fix.safe);
  const safeCount = problems.filter(isSafe).length;
  const fixAll: Action = {
    name: `Fix all (${safeCount})`,
    // Lints the document as it is now, in case it changed since.
    apply(view) {
      const text = view.state.doc.toString();
      const { edits } = fixEdits(text, lintDocument(view.state, rules));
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
  if (!fixWithAi || severity === "info" || severity === "hint") return [];
  return [
    {
      name: "Fix with AI",
      apply: (view, from) =>
        fixWithAi({ line: view.state.doc.lineAt(from).number, message }),
    },
  ];
}

/**
 * Replaces an unknown citation key with each suggestion, or defines it. The
 * analysis can be a few edits behind, so a suggestion only replaces the key
 * while the diagnostic's range still holds it.
 */
function citationActions(
  problem: FileDiagnostic,
  addReference: ((key: string) => void) | undefined,
): Action[] {
  const key = unknownCitationKey(problem);
  if (key === undefined) return [];
  const actions: Action[] = (problem.fixes ?? []).flatMap(({ title, edits }) =>
    edits.length === 1
      ? [
          {
            name: title,
            apply(view, from, to) {
              if (view.state.sliceDoc(from, to) === key)
                view.dispatch({
                  changes: { from, to, insert: edits[0]!.text },
                });
            },
          },
        ]
      : [],
  );
  if (addReference)
    actions.push({ name: "Add reference…", apply: () => addReference(key) });
  return actions;
}

/** True when the document has the lines and columns the problem names. */
function fitsIn(doc: Text, problem: LatexDiagnostic) {
  const endLine = problem.endLine ?? problem.line;
  if (problem.line < 1 || endLine > doc.lines) return false;
  const fits = (line: number, column: number | undefined) =>
    column === undefined || column - 1 <= doc.line(line).length;
  return fits(problem.line, problem.column) && fits(endLine, problem.endColumn);
}

/**
 * The project's problems in this file, from analysis and compiles, as editor
 * diagnostics. A problem the document no longer has room for, because it
 * changed since the analysis, is left out until the next one.
 */
export function projectDiagnostics(
  state: EditorState,
  problems: readonly FileDiagnostic[],
  addReference?: (key: string) => void,
  fixWithAi?: FixWithAi,
): Diagnostic[] {
  const editable = !state.readOnly;
  return problems.flatMap((problem) => {
    if (!fitsIn(state.doc, problem)) return [];
    const { actions: _, ...diagnostic } = toCodeMirrorDiagnostic(
      state,
      problem,
    );
    const actions = editable
      ? [
          ...citationActions(problem, addReference),
          ...fixActions(diagnostic, fixWithAi),
        ]
      : [];
    return [actions.length ? { ...diagnostic, actions } : diagnostic];
  });
}
