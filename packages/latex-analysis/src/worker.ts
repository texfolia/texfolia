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
  type OutlineItem,
} from "@texfolia/lint";

import {
  analyzeProject,
  type AnalyzeRequest,
  type AnalyzeResponse,
  type FileSymbols,
  scanFile,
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

/**
 * The state and answers of an analysis worker, without the worker: wire
 * `update` to its messages and `respond` to `postMessage`. It keeps each file's
 * incremental WASM document, symbols, outline markers, and prose between
 * requests, so a request sends only the files that changed, and forgets files
 * that leave the project.
 */
export function createProjectAnalysisWorker(
  respond: (response: AnalyzeResponse) => void,
): ProjectAnalysisWorker {
  const files = new Map<string, FileSymbols>();
  const analysisDocs = new Map<string, AnalysisDocument>();
  const outlineItems = new Map<string, OutlineItem[]>();
  const words = new Map<string, WordEvent[]>();
  // Each file's prose, which updates parse again only what changed.
  const prose = new Map<string, ProseDocument>();
  let latest: AnalyzeRequest | undefined;
  let packages: PackageCommands = {};

  function computeOutline(main: string | undefined) {
    if (!main) return [];
    if (outlineItems.size > 0) {
      return projectOutlineFromItems(outlineItems, main);
    }
    const sources = new Map<string, string>();
    for (const [path, file] of files) sources.set(path, file.text);
    return projectOutline(sources, main);
  }

  function answer({ paths, revision, main }: AnalyzeRequest) {
    respond({
      revision,
      analysis: analyzeProject(files, paths, packages),
      words: countWords(words, main),
      outline: computeOutline(main),
    });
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
        }
      const useWasm = isLintReady();
      for (const [path, text] of request.updates) {
        if (useWasm && texFile.test(path)) {
          let doc = analysisDocs.get(path);
          if (doc) doc.setText(text);
          else analysisDocs.set(path, (doc = createAnalysisDocument(text)));
          const syms = doc.symbols();
          files.set(path, {
            text,
            labels: syms.labels,
            citations: syms.citations,
            references: syms.references,
            bibliography: [],
            includes: syms.includes,
            graphicsPaths: syms.graphicsPaths,
            packages: syms.packages,
          });
          outlineItems.set(path, syms.outline);
        } else {
          analysisDocs.get(path)?.dispose();
          analysisDocs.delete(path);
          outlineItems.delete(path);
          files.set(path, scanFile(path, text));
        }
        if (/\.(?:tex|ltx)$/i.test(path)) {
          let document = prose.get(path);
          if (document) document.setText(text);
          else prose.set(path, (document = new ProseDocument(text)));
          words.set(path, wordEvents(document));
        }
      }
      latest = request;
      answer(request);
    },
    setPackageCommands(catalog) {
      packages = catalog;
      if (latest) answer(latest);
    },
    dispose() {
      for (const doc of analysisDocs.values()) doc.dispose();
      analysisDocs.clear();
      outlineItems.clear();
      files.clear();
      words.clear();
      prose.clear();
    },
  };
}
