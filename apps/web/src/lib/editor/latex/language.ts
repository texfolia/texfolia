import type { CompletionSource } from "@codemirror/autocomplete";
import {
  type Action,
  type Diagnostic,
  forEachDiagnostic,
  linter,
  setDiagnostics,
} from "@codemirror/lint";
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
import type {
  Diagnostic as LatexDiagnostic,
  LintConfig,
} from "@texfolia/latex";
import {
  createLintDocument,
  initLint,
  isLintReady,
  type LintOptions,
  type LintSession,
  type OffsetDiagnostic,
} from "@texfolia/lint";
import {
  type EditorView,
  ViewPlugin,
  type ViewUpdate,
} from "@uiw/react-codemirror";

import {
  type FileDiagnostic,
  unknownCitationKey,
} from "#/lib/editor/latex/analysis/analysis";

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
  /** Milliseconds to wait after typing before updating diagnostics; 0 is none. */
  getLintDelay?: () => number;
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
  getLintDelay,
  publishSyntax,
  addReference,
  fixWithAi,
}: EditorLanguageOptions): Extension[] {
  const isLatex = isLatexFilename(filename);
  const support = languageForFilename(filename, {
    enableAutocomplete: true,
  });

  const incrementalLint = ViewPlugin.fromClass(
    class {
      session: LintSession | null = null;
      currentDiagnostics: Diagnostic[] = [];
      private owned = new Set<Diagnostic>();
      // What the editor shows: the lint problems, the project's problems and
      // whether it was read-only, which decides the problems' actions.
      private shown:
        | {
            problems: readonly OffsetDiagnostic[];
            project: readonly FileDiagnostic[];
            readOnly: boolean;
          }
        | undefined;
      private generation = 0;
      private timer: ReturnType<typeof setTimeout> | null = null;
      private destroyed = false;

      constructor(private view: EditorView) {
        if (isLatex) {
          if (isLintReady()) {
            this.session = createLintDocument(view.state.doc.toString());
          } else {
            // Load the WASM core lazily on the first LaTeX file, in parallel with the editor.
            void initLint().then(
              () => {
                if (this.destroyed) return;
                this.session = createLintDocument(
                  this.view.state.doc.toString(),
                );
                this.refresh();
              },
              () => {
                // If WASM fails to load, project diagnostics still render.
                if (!this.destroyed) this.refresh();
              },
            );
          }
        }
        this.refresh();
      }

      update(update: ViewUpdate) {
        const problemsChanged = update.transactions.some((transaction) =>
          transaction.effects.some((effect) =>
            effect.is(projectProblemsChanged),
          ),
        );
        if (!update.docChanged && !problemsChanged) return;

        if (update.docChanged && this.session) {
          const session = this.session;
          update.changes.iterChanges((fromA, toA, fromB, _toB, inserted) => {
            session.replace(fromB, fromB + (toA - fromA), inserted.toString());
          });
        }
        if (this.timer !== null) {
          clearTimeout(this.timer);
          this.timer = null;
        }
        const delay = update.docChanged
          ? Math.max(0, getLintDelay?.() ?? 0)
          : 0;
        if (delay > 0) {
          this.timer = setTimeout(() => {
            this.timer = null;
            if (!this.destroyed) this.refresh();
          }, delay);
        } else {
          this.refresh();
        }
      }

      destroy() {
        this.destroyed = true;
        if (this.timer !== null) {
          clearTimeout(this.timer);
          this.timer = null;
        }
        this.session?.dispose();
        this.session = null;
      }

      private refresh() {
        const state = this.view.state;
        const rules = getLintRules?.();
        const problems =
          isLatex && this.session
            ? this.session.diagnostics({ rules, path: filename })
            : [];
        const project = getProblems();
        const last = this.shown;
        const moved = !last || !sameOffsetProblems(last.problems, problems);
        this.shown = { problems, project, readOnly: state.readOnly };
        if (moved)
          publishSyntax(
            problems.map((problem) => toFileDiagnostic(problem, filename)),
          );
        // Most edits leave the problems as they were, only moved with the
        // text, as the editor already moved their marks. Fixes look their
        // edits up when applied, so they hold too.
        if (
          last &&
          last.project === project &&
          last.readOnly === state.readOnly &&
          sameProblemsAnywhere(last.problems, problems) &&
          this.follow(state, problems)
        )
          return;

        const fresh: Diagnostic[] = [
          ...lintActions(
            state,
            problems,
            (_view, read) =>
              this.session
                ? read(this.session, {
                    rules: getLintRules?.(),
                    path: filename,
                  })
                : undefined,
            fixWithAi,
          ),
          ...projectDiagnostics(state, project, addReference, fixWithAi),
        ];

        this.currentDiagnostics = fresh;
        const gen = ++this.generation;
        queueMicrotask(() => {
          if (this.destroyed || gen !== this.generation) return;
          const preserved: Diagnostic[] = [];
          forEachDiagnostic(this.view.state, (diagnostic) => {
            if (!this.owned.has(diagnostic)) preserved.push(diagnostic);
          });
          this.owned = new Set(fresh);
          this.view.dispatch(
            setDiagnostics(this.view.state, [...fresh, ...preserved]),
          );
        });
      }

      /**
       * Whether the editor shows each lint problem where the lint found it,
       * and if so, moves `currentDiagnostics` to where the editor shows them,
       * for the linter that runs every source after typing pauses. A mark
       * whose text was deleted and typed again collapses, though the lint
       * finds the problem where it was.
       */
      private follow(
        state: EditorState,
        problems: readonly OffsetDiagnostic[],
      ) {
        const shown = new Map<Diagnostic, { from: number; to: number }>();
        forEachDiagnostic(state, (diagnostic, from, to) => {
          if (this.owned.has(diagnostic)) shown.set(diagnostic, { from, to });
        });
        const followed = problems.every((problem, index) => {
          const diagnostic = this.currentDiagnostics[index];
          const at = diagnostic && shown.get(diagnostic);
          return at?.from === problem.from && at.to === problem.to;
        });
        if (!followed) return false;
        this.currentDiagnostics = this.currentDiagnostics.map((diagnostic) => {
          const at = shown.get(diagnostic);
          if (!at || (at.from === diagnostic.from && at.to === diagnostic.to))
            return diagnostic;
          const moved = { ...diagnostic, ...at };
          // The editor may show either copy until the next dispatch.
          this.owned.add(moved);
          return moved;
        });
        return true;
      }
    },
  );

  return [
    ...(support
      ? [
          support,
          ...(isLatex && completion
            ? [support.language.data.of({ autocomplete: completion })]
            : []),
        ]
      : []),
    incrementalLint,
    // Keep @codemirror/lint active and cooperative with other lint sources
    // (such as spellcheck) without re-running the linter on their timer.
    linter((view) => view.plugin(incrementalLint)?.currentDiagnostics ?? [], {
      needsRefresh: () => false,
    }),
  ];
}

/**
 * The lint problems of a LaTeX document as editor diagnostics. In an editable
 * document a problem's fixes are its actions, or else "Fix with AI" is. When
 * several problems have safe fixes, each of them also offers "Fix all", which
 * applies every safe fix in the document as one change.
 */
export function editorLintDiagnostics(
  state: EditorState,
  rules: LintRules,
  fixWithAi?: FixWithAi,
): Diagnostic[] {
  const session = createLintDocument(state.doc.toString());
  try {
    const problems = session.diagnostics({ rules });
    return lintActions(
      state,
      problems,
      (view, read) => {
        const fresh = createLintDocument(view.state.doc.toString());
        try {
          return read(fresh, { rules });
        } finally {
          fresh.dispose();
        }
      },
      fixWithAi,
    );
  } finally {
    session.dispose();
  }
}

function toFileDiagnostic(
  problem: OffsetDiagnostic,
  filename: string,
): FileDiagnostic {
  return {
    source: problem.source,
    code: problem.code,
    severity: problem.severity,
    message: problem.message,
    path: problem.path ?? filename,
    line: problem.line,
    ...(problem.column !== undefined && { column: problem.column }),
    ...(problem.endLine !== undefined && { endLine: problem.endLine }),
    ...(problem.endColumn !== undefined && { endColumn: problem.endColumn }),
  };
}

/** Whether two lint results find the same problems, wherever they are. */
function sameProblemsAnywhere(
  a: readonly OffsetDiagnostic[],
  b: readonly OffsetDiagnostic[],
) {
  return (
    a.length === b.length &&
    a.every((problem, index) => {
      const other = b[index]!;
      return (
        problem.code === other.code &&
        problem.severity === other.severity &&
        problem.message === other.message &&
        (problem.fixes?.length ?? 0) === (other.fixes?.length ?? 0) &&
        (problem.fixes ?? []).every((fix, i) => {
          const otherFix = other.fixes![i]!;
          return fix.title === otherFix.title && fix.safe === otherFix.safe;
        })
      );
    })
  );
}

/** Whether two lint results match, down to their positions and fixes. */
export function sameOffsetProblems(
  a: readonly OffsetDiagnostic[],
  b: readonly OffsetDiagnostic[],
) {
  return (
    a.length === b.length &&
    a.every((problem, index) => {
      const other = b[index]!;
      return (
        problem.from === other.from &&
        problem.to === other.to &&
        problem.line === other.line &&
        problem.column === other.column &&
        problem.endLine === other.endLine &&
        problem.endColumn === other.endColumn &&
        problem.code === other.code &&
        problem.severity === other.severity &&
        problem.message === other.message &&
        sameFixes(problem.fixes, other.fixes)
      );
    })
  );
}

function sameFixes(a: OffsetDiagnostic["fixes"], b: OffsetDiagnostic["fixes"]) {
  if (!a?.length || !b?.length) return !a?.length && !b?.length;
  return (
    a.length === b.length &&
    a.every((fix, index) => {
      const other = b[index]!;
      return (
        fix.title === other.title &&
        fix.safe === other.safe &&
        fix.edits.length === other.edits.length &&
        fix.edits.every((edit, i) => {
          const otherEdit = other.edits[i]!;
          return (
            edit.from === otherEdit.from &&
            edit.to === otherEdit.to &&
            edit.text === otherEdit.text
          );
        })
      );
    })
  );
}

/** Runs `read` on a lint session of the document as it is now. */
type ReadLatest = <T>(
  view: EditorView,
  read: (session: LintSession, options: LintOptions) => T,
) => T | undefined;

function lintActions(
  state: EditorState,
  problems: readonly OffsetDiagnostic[],
  readLatest: ReadLatest,
  fixWithAi: FixWithAi | undefined,
): Diagnostic[] {
  const editable = !state.readOnly;
  const isSafe = (problem: OffsetDiagnostic) =>
    !!problem.fixes?.some((fix) => fix.safe);
  const safeCount = problems.filter(isSafe).length;
  const fixAll: Action = {
    name: `Fix all (${safeCount})`,
    // The document may have changed since this lint, so the fixes come from
    // the latest one.
    apply(view) {
      const edits = readLatest(view, (session, options) =>
        session.fixEdits(options),
      );
      if (!edits?.length) return;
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
    const actions: Action[] | undefined = problem.fixes?.length
      ? problem.fixes.map((fix, index) => ({
          name: fix.safe ? fix.title : `${fix.title} (unsafe)`,
          // The problem may have moved with edits since this lint, so its
          // fix comes from the latest one, where the editor shows it now.
          apply(view, from, to) {
            const latest = readLatest(view, (session, options) =>
              session.diagnostics(options),
            )?.find(
              (current) =>
                current.from === from &&
                current.to === to &&
                current.code === problem.code,
            )?.fixes?.[index];
            if (latest?.title !== fix.title) return;
            view.dispatch({
              changes: latest.edits.map(({ from, to, text: insert }) => ({
                from,
                to,
                insert,
              })),
            });
          },
        }))
      : undefined;

    const diagnostic: Diagnostic = {
      from: problem.from,
      to: problem.to,
      severity: problem.severity,
      message: problem.message,
      source: problem.code,
    };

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
