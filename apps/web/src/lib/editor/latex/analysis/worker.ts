import { isLatexFilename } from "@texfolia/codemirror-lang-latex";
import type { FileDiagnostic } from "@texfolia/latex";
import {
  countWords,
  ProseDocument,
  type WordEvent,
  wordEvents,
} from "@texfolia/latex-prose";
import {
  type AnalysisDocument,
  createAnalysisDocument,
  isLintReady,
  lint,
  type OutlineItem,
} from "@texfolia/lint";

import {
  analyzeProject,
  type AnalyzeRequest,
  type AnalyzeWorkerResponse,
  type FileSymbols,
  type LintRules,
  scanFile,
  type TextDelta,
} from "./analysis";
import { projectOutline, projectOutlineFromItems } from "./outline";

/** The commands each LaTeX package defines, by package name. */
export type PackageCommands = Readonly<Record<string, readonly string[]>>;

export type ProjectAnalysisWorker = {
  /** Applies a request's changes and answers it. */
  update(request: AnalyzeRequest): void;
  /**
   * Sets the package command catalog, which can load after the first
   * request, and answers the latest request again with it.
   */
  setPackageCommands(catalog: PackageCommands): void;
  /** Releases any incremental WASM documents held by this worker. */
  dispose?(): void;
};

const texFile = /\.(?:tex|ltx|sty|cls)$/i;

function applyDeltas(text: string, changes: readonly TextDelta[]): string {
  let next = text;
  for (const { from, to, insert } of changes) {
    next = next.slice(0, from) + insert + next.slice(to);
  }
  return next;
}

/**
 * The state and answers of an analysis worker, without the worker: wire
 * `update` to its messages and `respond` to `postMessage`. It keeps each file's
 * incremental WASM document, symbols, outline markers, and prose between
 * requests, so a request sends only the files that changed, and forgets files
 * that leave the project.
 */
export function createProjectAnalysisWorker(
  respond: (response: AnalyzeWorkerResponse) => void,
): ProjectAnalysisWorker {
  const files = new Map<string, FileSymbols>();
  const analysisDocs = new Map<string, AnalysisDocument>();
  const outlineItems = new Map<string, OutlineItem[]>();
  const words = new Map<string, WordEvent[]>();
  // Each file's prose, which updates parse again only what changed.
  const prose = new Map<string, ProseDocument>();
  // Each file's lint problems, linted again when it or the rules change.
  const lintProblems = new Map<string, FileDiagnostic[]>();
  let lintRules: LintRules | undefined;
  let lintRulesKey = "";
  let latest: AnalyzeRequest | undefined;
  let packages: PackageCommands = {};
  let catalogVersion = 0;
  let lastPackagesKey: string | undefined;

  function computeOutline(main: string | undefined) {
    if (!main) return [];
    if (outlineItems.size > 0) {
      return projectOutlineFromItems(outlineItems, main);
    }
    const sources = new Map<string, string>();
    for (const [path, file] of files) sources.set(path, file.text);
    return projectOutline(sources, main);
  }

  function currentPackagesKey() {
    const used = new Set<string>();
    for (const file of files.values()) {
      for (const pkg of file.packages) used.add(pkg);
    }
    return `${catalogVersion}\u0000${[...used].sort().join("\u0000")}`;
  }

  function answer({ paths, revision, main }: AnalyzeRequest) {
    const packagesKey = currentPackagesKey();
    const includeCommands = packagesKey !== lastPackagesKey;
    lastPackagesKey = packagesKey;
    const result = analyzeProject(files, paths, packages, { includeCommands });
    const analysis = includeCommands
      ? result
      : {
          labels: result.labels,
          citations: result.citations,
          problems: result.problems,
        };
    respond({
      revision,
      analysis,
      lint: [...lintProblems.values()].flat(),
      words: countWords(words, main),
      outline: computeOutline(main),
    });
  }

  function updateProse(path: string, text: string) {
    if (!/\.(?:tex|ltx)$/i.test(path)) return;
    let document = prose.get(path);
    if (document) document.setText(text);
    else prose.set(path, (document = new ProseDocument(text)));
    words.set(path, wordEvents(document));
  }

  function updateLint(path: string, text: string) {
    if (!isLatexFilename(path) || !isLintReady()) return;
    try {
      lintProblems.set(
        path,
        lint(text, { rules: lintRules, path }).map((problem) => ({
          ...problem,
          path,
        })),
      );
    } catch {
      lintProblems.delete(path);
    }
  }

  function updateFile(
    path: string,
    text: string,
    useWasm: boolean,
    changes?: readonly TextDelta[],
  ) {
    if (useWasm && texFile.test(path)) {
      let doc = analysisDocs.get(path);
      if (!doc) {
        doc = createAnalysisDocument(text);
        analysisDocs.set(path, doc);
      } else if (changes) {
        for (const { from, to, insert } of changes)
          doc.replace(from, to, insert);
      } else {
        doc.setText(text);
      }
      const { outline, ...symbols } = doc.symbols();
      files.set(path, { text, ...symbols, bibliography: [] });
      outlineItems.set(path, outline);
    } else {
      analysisDocs.get(path)?.dispose();
      analysisDocs.delete(path);
      outlineItems.delete(path);
      files.set(path, scanFile(path, text));
    }
    updateProse(path, text);
    updateLint(path, text);
  }

  return {
    update(request) {
      const paths = new Set(request.paths);
      for (const path of files.keys())
        if (!paths.has(path)) {
          files.delete(path);
          analysisDocs.get(path)?.dispose();
          analysisDocs.delete(path);
          outlineItems.delete(path);
          words.delete(path);
          prose.delete(path);
          lintProblems.delete(path);
        }
      const rulesKey = JSON.stringify(request.lintRules ?? {});
      if (rulesKey !== lintRulesKey) {
        lintRulesKey = rulesKey;
        lintRules = request.lintRules;
        for (const [path, file] of files) updateLint(path, file.text);
      }
      const useWasm = isLintReady();
      for (const [path, text] of request.updates)
        updateFile(path, text, useWasm);
      if (request.deltas) {
        for (const [path, changes] of request.deltas) {
          const prev = files.get(path);
          if (!prev || changes.length === 0) continue;
          updateFile(path, applyDeltas(prev.text, changes), useWasm, changes);
        }
      }
      latest = request;
      answer(request);
    },
    setPackageCommands(catalog) {
      packages = catalog;
      catalogVersion++;
      if (latest) answer(latest);
    },
    dispose() {
      for (const doc of analysisDocs.values()) doc.dispose();
      analysisDocs.clear();
      outlineItems.clear();
      files.clear();
      words.clear();
      prose.clear();
      lintProblems.clear();
      lastPackagesKey = undefined;
    },
  };
}
