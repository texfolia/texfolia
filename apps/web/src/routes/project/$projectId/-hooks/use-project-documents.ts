import type { FileDiagnostic } from "@texfolia/latex";
import { emptyWordCount, type WordCount } from "@texfolia/latex-prose";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useStableValue } from "#/hooks/use-stable-value";
import {
  type AnalyzeResponse,
  emptyAnalysis,
} from "#/lib/editor/latex/analysis/analysis";
import { LatexAnalyzer } from "#/lib/editor/latex/analysis/analyzer";
import { latexCompletion } from "#/lib/editor/latex/analysis/completion";
import type { OutlineEntry } from "#/lib/editor/latex/analysis/outline";
import { createAnalysisWorker } from "#/lib/editor/latex/workers";
import { createStore } from "#/lib/external-store";
import { projectMainFile } from "#/lib/projects/main-file";
import { type ProjectNode, projectPaths } from "#/lib/projects/paths";

import { sameProblems } from "./use-workspace-problems";

function sameWordCount(a: WordCount, b: WordCount): boolean {
  if (a === b) return true;
  if (
    a.text !== b.text ||
    a.headers !== b.headers ||
    a.captions !== b.captions ||
    a.total !== b.total ||
    a.sections.length !== b.sections.length ||
    a.files.length !== b.files.length
  ) {
    return false;
  }
  for (let i = 0; i < a.sections.length; i++) {
    const sa = a.sections[i]!;
    const sb = b.sections[i]!;
    if (
      sa.path !== sb.path ||
      sa.line !== sb.line ||
      sa.title !== sb.title ||
      sa.level !== sb.level ||
      sa.text !== sb.text ||
      sa.headers !== sb.headers ||
      sa.captions !== sb.captions
    ) {
      return false;
    }
  }
  for (let i = 0; i < a.files.length; i++) {
    const fa = a.files[i]!;
    const fb = b.files[i]!;
    if (
      fa.path !== fb.path ||
      fa.text !== fb.text ||
      fa.headers !== fb.headers ||
      fa.captions !== fb.captions
    ) {
      return false;
    }
  }
  return true;
}

function sameOutline(
  a: readonly OutlineEntry[],
  b: readonly OutlineEntry[],
): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const ea = a[i]!;
    const eb = b[i]!;
    if (
      ea.path !== eb.path ||
      ea.line !== eb.line ||
      ea.title !== eb.title ||
      ea.level !== eb.level ||
      !sameOutline(ea.children, eb.children)
    ) {
      return false;
    }
  }
  return true;
}

function samePaths(
  a: ReadonlyMap<string, string>,
  b: ReadonlyMap<string, string>,
) {
  if (a.size !== b.size) return false;
  const other = b.entries();
  for (const [id, path] of a) {
    const entry = other.next().value;
    if (entry?.[0] !== id || entry[1] !== path) return false;
  }
  return true;
}

/**
 * The project's files by path, and what their LaTeX sources define. Each
 * analysis lands in stores that readers subscribe to; only a change to its
 * problems renders the workspace.
 */
export function useProjectDocuments(
  nodes: ProjectNode[],
  chosenMain: string | null,
) {
  // Nodes are new objects after each refresh; their paths rarely change.
  const paths = useStableValue(
    useMemo(() => projectPaths(nodes), [nodes]),
    samePaths,
  );
  const filenames = useMemo(() => [...paths.values()], [paths]);
  const mainFile = useMemo(
    () => projectMainFile(paths, chosenMain),
    [paths, chosenMain],
  );
  // The analysis worker follows the project and reports each result.
  const [analyzer] = useState(() => new LatexAnalyzer(createAnalysisWorker));
  const [latest] = useState(() =>
    createStore<AnalyzeResponse>({
      revision: 0,
      analysis: emptyAnalysis,
      words: emptyWordCount,
      outline: [],
    }),
  );
  const [words] = useState(() => createStore(emptyWordCount));
  const [outline] = useState(() => createStore<OutlineEntry[]>([]));
  const [problems, setProblems] = useState<FileDiagnostic[]>(
    emptyAnalysis.problems,
  );
  const shownProblems = useRef(problems);
  useEffect(() => {
    analyzer.open((result) => {
      latest.set(result);
      if (!sameWordCount(words.get(), result.words)) words.set(result.words);
      if (!sameOutline(outline.get(), result.outline))
        outline.set(result.outline);
      const next = result.analysis.problems;
      if (sameProblems(shownProblems.current, next)) return;
      shownProblems.current = next;
      setProblems(next);
    });
    return () => analyzer.close();
  }, [analyzer, latest, words, outline]);
  useEffect(
    () => analyzer.setProject(filenames, mainFile?.path),
    [analyzer, filenames, mainFile?.path],
  );
  const update = useCallback(
    (path: string, text: string) => analyzer.update(path, text),
    [analyzer],
  );
  const revision = analyzer.revision;
  const readAnalysis = useCallback(() => latest.get().analysis, [latest]);
  const completion = useMemo(
    () => latexCompletion(readAnalysis, filenames),
    [readAnalysis, filenames],
  );
  return {
    paths,
    filenames,
    mainFile,
    /** The latest analysis's problems, a new list only when they change. */
    problems,
    /** The main document's word count, which follows every analysis. */
    words,
    /** The document outline emitted by the analysis worker. */
    outline,
    update,
    revision,
    completion,
    readAnalysis,
    /** Calls the listener after each analysis, for views that show it. */
    subscribeAnalysis: latest.subscribe,
  };
}
