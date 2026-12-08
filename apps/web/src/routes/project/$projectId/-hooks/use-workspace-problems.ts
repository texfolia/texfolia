import type { DiagnosticFix, FileDiagnostic, TextEdit } from "@texfolia/latex";
import {
  useCallback,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { useStableValue } from "#/hooks/use-stable-value";
import { createStore, type Store } from "#/lib/external-store";
import {
  useWorkspace,
  useWorkspaceActions,
} from "#/lib/workspace/workspace-provider";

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

/** Each open editor's lint and syntax problems, by path. */
export type SyntaxProblems = Store<ReadonlyMap<string, FileDiagnostic[]>>;

/**
 * Merges analysis, compile-log and config problems. Editors report their own
 * lint and syntax problems as they type, so those go to a store outside React
 * that only the components listing every problem read: typing never renders
 * the workspace.
 */
export function useWorkspaceProblems({
  analysis: latestAnalysis,
  compile,
  config,
}: {
  analysis: FileDiagnostic[];
  compile: FileDiagnostic[];
  /** Problems in texfolia.toml. */
  config: FileDiagnostic[];
}) {
  // Each analysis is a new list; most edits leave its problems as they were.
  const analysis = useStableValue(latestAnalysis, sameProblems);
  const [syntax] = useState<SyntaxProblems>(() => createStore(new Map()));
  const reportSyntax = useCallback(
    (path: string, problems: FileDiagnostic[]) => {
      const previous = syntax.get();
      const next = problems.map((problem) => ({ ...problem, path }));
      if (sameProblems(previous.get(path) ?? [], next)) return;
      syntax.set(new Map(previous).set(path, next));
    },
    [syntax],
  );
  const projectProblems = useMemo(
    () => [...analysis, ...compile, ...config],
    [analysis, compile, config],
  );
  // Editors show their own syntax problems; these are the rest, by file.
  const latestProblems = useMemo(() => {
    const byPath = new Map<string, FileDiagnostic[]>();
    for (const problem of projectProblems) {
      const list = byPath.get(problem.path) ?? [];
      list.push(problem);
      byPath.set(problem.path, list);
    }
    return byPath;
  }, [projectProblems]);
  // Files whose problems are unchanged keep their list, so their editors,
  // which select only their own, don't render.
  const problems = useStableEntries(latestProblems, sameProblems);
  return { problems, projectProblems, syntax, reportSyntax };
}

/**
 * Every problem in the project: analysis, compile, config, and each editor's
 * lint and syntax problems, leaving out files no longer in the project.
 */
export function allProblems(
  projectProblems: readonly FileDiagnostic[],
  syntax: ReadonlyMap<string, FileDiagnostic[]>,
  paths: ReadonlyMap<string, string>,
) {
  if (!syntax.size) return projectProblems;
  const files = new Set(paths.values());
  return [
    ...projectProblems,
    ...[...syntax]
      .filter(([path]) => files.has(path))
      .flatMap(([, problems]) => problems),
  ];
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

function countProblems(
  projectProblems: readonly FileDiagnostic[],
  syntax: ReadonlyMap<string, FileDiagnostic[]>,
  paths: ReadonlyMap<string, string>,
) {
  let count = projectProblems.length;
  if (!syntax.size) return count;
  const files = new Set(paths.values());
  for (const [path, problems] of syntax)
    if (files.has(path)) count += problems.length;
  return count;
}

/** Every problem in the project, rendering when the list changes. */
export function useAllProblems() {
  const { syntaxProblems } = useWorkspaceActions();
  const syntax = useSyncExternalStore(
    syntaxProblems.subscribe,
    syntaxProblems.get,
    syntaxProblems.get,
  );
  const { projectProblems, paths } = useWorkspace(
    ({ projectProblems, paths }) => ({ projectProblems, paths }),
  );
  return useMemo(
    () => allProblems(projectProblems, syntax, paths),
    [projectProblems, syntax, paths],
  );
}

/** How many problems the project has, rendering only when that changes. */
export function useProblemCount() {
  const { syntaxProblems } = useWorkspaceActions();
  const { projectProblems, paths } = useWorkspace(
    ({ projectProblems, paths }) => ({ projectProblems, paths }),
  );
  const count = useCallback(
    () => countProblems(projectProblems, syntaxProblems.get(), paths),
    [projectProblems, syntaxProblems, paths],
  );
  return useSyncExternalStore(syntaxProblems.subscribe, count, count);
}
