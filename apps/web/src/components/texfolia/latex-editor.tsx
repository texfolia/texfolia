import type { CompletionSource } from "@codemirror/autocomplete";
import {
  isLatexFilename,
  languageForFilename,
} from "@texfolia/codemirror-lang-latex";
import type { FileDiagnostic } from "@texfolia/latex";
import CodeMirror, {
  EditorState,
  EditorView,
  type Extension,
} from "@uiw/react-codemirror";
import { cn } from "cn";
import { useEffect, useMemo, useRef, useState } from "react";

import {
  editorLanguage,
  type LintRules,
  projectProblemsChanged,
} from "#/lib/editor/latex/language";
import { cachedLatexMacros, mathPreview } from "#/lib/editor/math/preview";

const none: readonly FileDiagnostic[] = [];

/** Colors from the shadcn theme variables, so the editor follows the page. */
const themeVariables = EditorView.theme({
  "&": {
    backgroundColor: "var(--background)",
    color: "var(--foreground)",
  },
  "&.cm-focused": { outline: "none" },
  ".cm-content": { caretColor: "var(--foreground)" },
  ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--foreground)" },
  ".cm-gutters": {
    backgroundColor: "var(--background)",
    color: "var(--muted-foreground)",
    borderRightColor: "var(--border)",
  },
  ".cm-activeLine, .cm-activeLineGutter": {
    backgroundColor: "color-mix(in oklab, var(--muted) 60%, transparent)",
  },
  "&.cm-focused .cm-selectionBackground, .cm-selectionLayer .cm-selectionBackground, .cm-content ::selection":
    {
      background:
        "color-mix(in oklab, var(--primary) 20%, transparent) !important",
    },
  ".cm-panels, .cm-tooltip": {
    backgroundColor: "var(--popover)",
    color: "var(--popover-foreground)",
    borderColor: "var(--border)",
  },
});

export type LatexEditorProps = {
  value: string;
  onChange?: (value: string) => void;
  /** Picks the language: `.tex`, `.sty`, `.cls`, `.bib` and `.bst`. */
  filename?: string;
  readOnly?: boolean;
  /** Underlines LaTeX lint problems, with their quick fixes. Defaults to true. */
  lint?: boolean;
  /** Lint rule levels, as in `texfolia.toml`'s `[lint.rules]`. */
  lintRules?: LintRules;
  /** Receives this file's lint problems after each lint. */
  onLintProblems?: (problems: FileDiagnostic[]) => void;
  /** Problems from elsewhere, such as a compile, shown with lint's. */
  problems?: readonly FileDiagnostic[];
  /** Offered as a quick fix for citation keys no bibliography defines. */
  onAddReference?: (key: string) => void;
  /** Completions for commands, labels and citations. */
  completion?: CompletionSource;
  /** Renders the math under the cursor with KaTeX. Defaults to true. */
  mathPreview?: boolean;
  /** Replaces the theme that follows the shadcn color variables. */
  theme?: Extension;
  extensions?: Extension[];
  className?: string;
  "aria-label"?: string;
};

/** A CodeMirror editor for LaTeX, with lint, completions and math preview. */
export function LatexEditor({
  value,
  onChange,
  filename = "main.tex",
  readOnly = false,
  lint = true,
  lintRules,
  onLintProblems,
  problems = none,
  onAddReference,
  completion,
  mathPreview: previewMath = true,
  theme = themeVariables,
  extensions: extra,
  className,
  "aria-label": label = `${filename} source`,
}: LatexEditorProps) {
  const [view, setView] = useState<EditorView | null>(null);
  // Read by the extensions, which last as long as the editor.
  const latest = useRef({ value, problems, lintRules, onLintProblems });
  latest.current = { value, problems, lintRules, onLintProblems };

  const extensions = useMemo(() => {
    const isLatex = isLatexFilename(filename);
    const language = lint
      ? editorLanguage({
          filename,
          completion,
          getProblems: () => latest.current.problems,
          getLintRules: () => latest.current.lintRules,
          publishSyntax: (found) => latest.current.onLintProblems?.(found),
          addReference: onAddReference,
        })
      : [
          languageForFilename(filename, {
            enableAutocomplete: !readOnly,
            enableLinting: false,
          }) ?? [],
        ];
    return [
      ...language,
      ...(isLatex && previewMath
        ? [
            mathPreview({
              getMacros: cachedLatexMacros(() => latest.current.value),
            }),
          ]
        : []),
      ...(readOnly ? [EditorState.readOnly.of(true)] : []),
      ...(extra ?? []),
    ];
  }, [
    filename,
    lint,
    completion,
    onAddReference,
    previewMath,
    readOnly,
    extra,
  ]);

  // The linter reads problems lazily, so it reruns when they change.
  useEffect(() => {
    view?.dispatch({ effects: projectProblemsChanged.of() });
  }, [view, problems]);

  return (
    <CodeMirror
      value={value}
      onChange={onChange}
      readOnly={readOnly}
      height="100%"
      theme={theme}
      extensions={extensions}
      onCreateEditor={setView}
      aria-label={label}
      className={cn(
        "min-h-0 flex-1 overflow-hidden [&>.cm-editor]:h-full",
        className,
      )}
    />
  );
}
