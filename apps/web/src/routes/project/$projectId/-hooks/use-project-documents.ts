import type { FileDiagnostic } from "@texfolia/latex";
import {
  type AnalyzeResponse,
  emptyAnalysis,
  LatexAnalyzer,
} from "@texfolia/latex-analysis";
import { latexCompletion } from "@texfolia/latex-analysis/completion";
import { emptyWordCount } from "@texfolia/latex-prose";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useStableValue } from "#/hooks/use-stable-value";
import { createAnalysisWorker } from "#/lib/editor/latex/workers";
import { createStore } from "#/lib/external-store";
import { projectMainFile } from "#/lib/projects/main-file";
import { type ProjectNode, projectPaths } from "#/lib/projects/paths";

import { sameProblems } from "./use-workspace-problems";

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
    }),
  );
  const [words] = useState(() => createStore(emptyWordCount));
  const [problems, setProblems] = useState<FileDiagnostic[]>(
    emptyAnalysis.problems,
  );
  const shownProblems = useRef(problems);
  useEffect(() => {
    analyzer.open((result) => {
      latest.set(result);
      // Plain JSON from the worker. Most edits change neither the counts
      // nor the problems.
      if (JSON.stringify(words.get()) !== JSON.stringify(result.words))
        words.set(result.words);
      const next = result.analysis.problems;
      if (sameProblems(shownProblems.current, next)) return;
      shownProblems.current = next;
      setProblems(next);
    });
    return () => analyzer.close();
  }, [analyzer, latest, words]);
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
    update,
    revision,
    completion,
    readAnalysis,
    /** Calls the listener after each analysis, for views that show it. */
    subscribeAnalysis: latest.subscribe,
  };
}
