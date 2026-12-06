import type { FileDiagnostic } from "@texfolia/latex";
import { useCallback, useMemo, useRef, useState } from "react";

import { useStableValue } from "#/hooks/use-stable-value";

// Problems are plain JSON, and each tool builds its fields in the same order.
function sameProblem(a: FileDiagnostic, b: FileDiagnostic) {
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}

export function sameProblems(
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
  const latestProblems = useMemo(() => {
    const byPath = new Map<string, FileDiagnostic[]>();
    for (const problem of [...analysis, ...compile, ...config]) {
      const list = byPath.get(problem.path) ?? [];
      list.push(problem);
      byPath.set(problem.path, list);
    }
    return byPath;
  }, [analysis, compile, config]);
  // Files whose problems are unchanged keep their list, so their editors,
  // which select only their own, don't render.
  const problems = useStableEntries(latestProblems, sameProblems);
  return { problems, allProblems, reportSyntax };
}

/** The map, with each value that equals the previous one for its key kept. */
function useStableEntries<K, V>(
  map: ReadonlyMap<K, V>,
  equal: (a: V, b: V) => boolean,
): ReadonlyMap<K, V> {
  const previous = useRef({ input: map, output: map });
  if (previous.current.input !== map) {
    const before = previous.current.output;
    const output = new Map(map);
    for (const [key, value] of output) {
      const old = before.get(key);
      if (old !== undefined && equal(old, value)) output.set(key, old);
    }
    previous.current = { input: map, output };
  }
  return previous.current.output;
}
