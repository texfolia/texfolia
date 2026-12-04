import {
  type AnalyzeResponse,
  emptyAnalysis,
  LatexAnalyzer,
} from "@texfolia/latex-analysis";
import { latexCompletion } from "@texfolia/latex-analysis/completion";
import { emptyWordCount } from "@texfolia/latex-prose";
import { useCallback, useEffect, useMemo, useState } from "react";

import { useStableCallback } from "#/hooks/use-stable-callback";
import { useStableValue } from "#/hooks/use-stable-value";
import { createAnalysisWorker } from "#/lib/editor/latex/workers";
import { projectMainFile } from "#/lib/projects/main-file";
import { type ProjectNode, projectPaths } from "#/lib/projects/paths";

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

/** The project's files by path, and what their LaTeX sources define. */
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
  const [result, setResult] = useState<AnalyzeResponse>({
    revision: 0,
    analysis: emptyAnalysis,
    words: emptyWordCount,
  });
  useEffect(() => {
    analyzer.open(setResult);
    return () => analyzer.close();
  }, [analyzer]);
  useEffect(
    () => analyzer.setProject(filenames, mainFile?.path),
    [analyzer, filenames, mainFile?.path],
  );
  const update = useCallback(
    (path: string, text: string) => analyzer.update(path, text),
    [analyzer],
  );
  const revision = analyzer.revision;
  const readAnalysis = useStableCallback(() => result.analysis);
  const completion = useMemo(
    () => latexCompletion(readAnalysis, filenames),
    [readAnalysis, filenames],
  );
  return {
    paths,
    filenames,
    mainFile,
    result,
    update,
    revision,
    completion,
    readAnalysis,
  };
}
