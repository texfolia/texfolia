import type { FileDiagnostic } from "@texfolia/latex";
import { useCallback, useMemo, useState } from "react";

import { useStableValue } from "#/hooks/use-stable-value";

// Problems are plain JSON, and each tool builds its fields in the same order.
function sameProblem(a: FileDiagnostic, b: FileDiagnostic) {
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}

function sameProblems(
  a: readonly FileDiagnostic[],
  b: readonly FileDiagnostic[],
) {
  return (
    a.length === b.length &&
    a.every((problem, index) => sameProblem(problem, b[index]!))
  );
}

/**
 * Merges analysis, compile-log, config and editor syntax problems. Syntax
 * problems of files no longer in the project are dropped.
 */
export function useWorkspaceProblems({
  analysis: latestAnalysis,
  compile,
  config,
  filenames,
}: {
  analysis: FileDiagnostic[];
  compile: FileDiagnostic[];
  /** Problems in texfolia.toml. */
  config: FileDiagnostic[];
  filenames: string[];
}) {
  // Each analysis is a new list; most edits leave its problems as they were.
  const analysis = useStableValue(latestAnalysis, sameProblems);
  const [syntax, setSyntax] = useState(new Map<string, FileDiagnostic[]>());
  const reportSyntax = useCallback(
    (path: string, problems: FileDiagnostic[]) => {
      const next = problems.map((problem) => ({ ...problem, path }));
      setSyntax((previous) => {
        if (sameProblems(previous.get(path) ?? [], next)) return previous;
        return new Map(previous).set(path, next);
      });
    },
    [],
  );
  const filenameSet = useMemo(() => new Set(filenames), [filenames]);
  const allProblems = useMemo(
    () => [
      ...analysis,
      ...compile,
      ...config,
      ...[...syntax]
        .filter(([path]) => filenameSet.has(path))
        .flatMap(([, problems]) => problems),
    ],
    [analysis, compile, config, syntax, filenameSet],
  );
  // Editors show their own syntax problems; these are the rest, by file.
  const problems = useMemo(() => {
    const byPath = new Map<string, FileDiagnostic[]>();
    for (const problem of [...analysis, ...compile, ...config]) {
      const list = byPath.get(problem.path) ?? [];
      list.push(problem);
      byPath.set(problem.path, list);
    }
    return byPath;
  }, [analysis, compile, config]);
  return { problems, allProblems, reportSyntax };
}
