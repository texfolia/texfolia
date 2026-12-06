import type { DiagnosticFix, FileDiagnostic, TextEdit } from "@texfolia/latex";
import { useCallback, useMemo, useRef, useState } from "react";

import { useStableValue } from "#/hooks/use-stable-value";

function sameEdit(a: TextEdit, b: TextEdit) {
  return (
    a === b ||
    (a.line === b.line &&
      a.column === b.column &&
      a.endLine === b.endLine &&
      a.endColumn === b.endColumn &&
      a.text === b.text)
  );
}

function sameFix(a: DiagnosticFix, b: DiagnosticFix) {
  return (
    a === b ||
    (a.title === b.title &&
      a.safe === b.safe &&
      a.edits.length === b.edits.length &&
      a.edits.every((edit, i) => {
        const other = b.edits[i];
        return other !== undefined && sameEdit(edit, other);
      }))
  );
}

function sameData(
  a: FileDiagnostic["data"],
  b: FileDiagnostic["data"],
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    if (!Object.hasOwn(b, key) || a[key] !== b[key]) return false;
  }
  return true;
}

function sameProblem(a: FileDiagnostic, b: FileDiagnostic) {
  if (a === b) return true;
  if (
    a.source !== b.source ||
    a.code !== b.code ||
    a.severity !== b.severity ||
    a.message !== b.message ||
    a.path !== b.path ||
    a.line !== b.line ||
    a.column !== b.column ||
    a.endLine !== b.endLine ||
    a.endColumn !== b.endColumn
  ) {
    return false;
  }
  if (!sameData(a.data, b.data)) return false;
  const fixesA = a.fixes;
  const fixesB = b.fixes;
  if (fixesA === fixesB) return true;
  if (!fixesA || !fixesB || fixesA.length !== fixesB.length) return false;
  return fixesA.every((fix, i) => sameFix(fix, fixesB[i]!));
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
