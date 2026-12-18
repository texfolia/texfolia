import type { Config } from "@texfolia/latex";
import { CONFIG_FILENAME } from "@texfolia/latex";
import { createEffect, createMemo, createSignal } from "solid-js";

import type { MemberProject } from "~/data/projects/load";
import type { CollaborativeDocuments } from "~/lib/collaboration/documents";
import {
  emptyAnalysis,
  type AnalyzeResponse,
  type FileDiagnostic,
} from "~/lib/editor/latex/analysis/analysis";
import { LatexAnalyzer } from "~/lib/editor/latex/analysis/analyzer";
import { latexCompletion } from "~/lib/editor/latex/analysis/completion";
import { mapLimit } from "~/lib/map-limit";
import { fetchSource } from "~/lib/storage/browser";

import { fileProfile } from "./file-profile";
import { createAnalysisWorker } from "./latex/workers";

type ProjectFile = MemberProject["documents"][number];
const readLimit = 6;

export function createProjectSources({
  data,
  files,
  mainFile,
  session,
  config,
  configProblems,
  setStatus,
}: {
  data: MemberProject;
  files: () => ProjectFile[];
  mainFile: () => { path: string } | undefined;
  session: () => { documents: CollaborativeDocuments } | undefined;
  config: () => Config | undefined;
  configProblems: () => FileDiagnostic[];
  setStatus: (message: string) => void;
}) {
  const analyzer = new LatexAnalyzer(createAnalysisWorker);
  const [result, setResult] = createSignal<AnalyzeResponse>();
  const [syntax, setSyntax] = createSignal(new Map<string, FileDiagnostic[]>());
  const analysis = () => result()?.analysis ?? emptyAnalysis;
  const filePaths = createMemo(() => files().map(({ path }) => path));
  const completion = createMemo(() => latexCompletion(analysis, filePaths()));
  const problems = createMemo(() => {
    const open = syntax();
    const paths = new Set(filePaths());
    return [
      ...analysis().problems,
      ...configProblems(),
      ...(result()?.lint ?? []).filter((item) => !open.has(item.path)),
      ...Array.from(open.values()).flat(),
    ].filter((item) => paths.has(item.path));
  });

  function publishSyntax(path: string, items: FileDiagnostic[] | undefined) {
    setSyntax((previous) => {
      const next = new Map(previous);
      if (items) next.set(path, items);
      else next.delete(path);
      return next;
    });
  }

  createEffect(
    () => ({ active: session(), rules: config()?.lint?.rules }),
    ({ active, rules }) => {
      if (active) analyzer.setLintRules(rules);
    },
  );
  createEffect(
    () => ({ active: session(), paths: filePaths(), main: mainFile()?.path }),
    ({ active, paths, main }) => {
      if (active) analyzer.setProject(paths, main);
    },
  );
  const sourceText = new Map(Object.entries(data.sourceContents));
  const versions = new Map(
    Object.entries(data.sourceVersions).map(([id, source]) => [
      id,
      source.objectKey,
    ]),
  );
  const reads = new Map<string, AbortController>();
  async function readSource(file: ProjectFile, objectKey?: string | null) {
    const { id, path } = file;
    if (file.kind !== "text" || !fileProfile(path).analyze) return;
    reads.get(id)?.abort();
    const live = session()?.documents.get(id);
    if (live?.getStatus().ready) {
      analyzer.update(path, live.text.toString());
      return;
    }
    const saved = sourceText.get(id);
    if (saved !== undefined && objectKey === undefined) {
      analyzer.update(path, saved);
      return;
    }
    const controller = new AbortController();
    reads.set(id, controller);
    const { signal } = controller;
    try {
      const response = await fetchSource(data.id, id, path, objectKey, signal);
      const text = await response.text();
      if (!signal.aborted) {
        sourceText.set(id, text);
        analyzer.update(path, text);
      }
    } catch {
      if (!signal.aborted) setStatus(`Could not analyze ${path}.`);
    } finally {
      if (reads.get(id) === controller) reads.delete(id);
    }
  }

  createEffect(
    () => ({ active: session(), sources: files() }),
    ({ active, sources }) => {
      if (!active) return;
      let cancelled = false;
      void mapLimit(sources, readLimit, async (file) => {
        if (!cancelled) await readSource(file);
      });
      return () => {
        cancelled = true;
        for (const controller of reads.values()) controller.abort();
        reads.clear();
      };
    },
  );

  function invalidate(next: MemberProject["sourceVersions"]) {
    for (const [id, key] of versions) {
      if (next[id]?.objectKey !== key) sourceText.delete(id);
    }
    versions.clear();
    for (const [id, source] of Object.entries(next))
      versions.set(id, source.objectKey);
  }
  function changed(id: string, path: string | undefined, value: string) {
    sourceText.set(id, value);
    reads.get(id)?.abort();

    if (path && fileProfile(path).analyze) analyzer.update(path, value);
  }
  function remote(
    nodeId: string,
    file: ProjectFile | undefined,
    objectKey: string | null,
  ) {
    versions.set(nodeId, objectKey);

    if (file && !session()?.documents.get(nodeId)?.getStatus().ready) {
      sourceText.delete(nodeId);
      void readSource(file, objectKey);
    }
  }
  function searchSources(signal: AbortSignal) {
    return mapLimit(
      files().filter((file) => file.kind === "text"),
      readLimit,
      async ({ id, path }) => {
        signal.throwIfAborted();
        const live = session()?.documents.get(id);
        if (live?.getStatus().ready)
          return { path, text: live.text.toString() };
        const response = await fetchSource(
          data.id,
          id,
          path,
          undefined,
          signal,
        );
        return { path, text: await response.text() };
      },
    );
  }
  return {
    open: () => analyzer.open(setResult),
    close: () => analyzer.close(),
    changed,
    remote,
    invalidate,
    api: {
      searchSources,
      savedText: (id: string) => sourceText.get(id),
      problems,
      publishSyntax,
      completion,
      problemsForPath: (path: string) =>
        path === CONFIG_FILENAME
          ? configProblems()
          : analysis().problems.filter(
              (diagnostic) => diagnostic.path === path,
            ),
    },
  };
}
