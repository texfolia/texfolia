import {
  countWords,
  ProseDocument,
  type WordEvent,
  wordEvents,
} from "@texfolia/latex-prose";

import {
  analyzeProject,
  type AnalyzeRequest,
  type AnalyzeResponse,
  type FileSymbols,
  scanFile,
} from "./analysis";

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
};

/**
 * The state and answers of an analysis worker, without the worker: wire
 * `update` to its messages and `respond` to `postMessage`. It keeps each file's
 * symbols and prose between requests, so a request sends only the files that
 * changed, and forgets files that leave the project.
 */
export function createProjectAnalysisWorker(
  respond: (response: AnalyzeResponse) => void,
): ProjectAnalysisWorker {
  const files = new Map<string, FileSymbols>();
  const words = new Map<string, WordEvent[]>();
  // Each file's prose, which updates parse again only what changed.
  const prose = new Map<string, ProseDocument>();
  let latest: AnalyzeRequest | undefined;
  let packages: PackageCommands = {};

  function answer({ paths, revision, main }: AnalyzeRequest) {
    respond({
      revision,
      analysis: analyzeProject(files, paths, packages),
      words: countWords(words, main),
    });
  }

  return {
    update(request) {
      const paths = new Set(request.paths);
      for (const path of files.keys())
        if (!paths.has(path)) {
          files.delete(path);
          words.delete(path);
          prose.delete(path);
        }
      for (const [path, text] of request.updates) {
        files.set(path, scanFile(path, text));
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
  };
}
