import {
  type AnalysisDocument,
  createAnalysisDocument,
  initLint,
} from "@texfolia/lint";

import {
  analyzeProject,
  type AnalyzeRequest,
  type AnalyzeResponse,
  type FileSymbols,
  fileSymbols,
  isTexPath,
} from "./analysis";
import { projectOutline } from "./outline";
import packages from "./package-commands.json";

const files = new Map<string, FileSymbols>();
const documents = new Map<string, AnalysisDocument>();
const ready = initLint();
// The page replaces a worker that reports an error.
ready.catch(reportError);

function forget(path: string) {
  documents.get(path)?.dispose();
  documents.delete(path);
  files.delete(path);
}

// Requests wait for the same promise, so they are handled in order.
self.onmessage = async ({ data }: MessageEvent<AnalyzeRequest>) => {
  await ready;
  const paths = new Set(data.paths);
  for (const path of files.keys()) if (!paths.has(path)) forget(path);
  for (const [path, text] of data.updates) {
    forget(path);
    if (isTexPath(path)) documents.set(path, createAnalysisDocument(text));
    files.set(path, fileSymbols(path, text, documents.get(path)));
  }
  for (const [path, changes] of data.deltas ?? []) {
    let text = files.get(path)?.text ?? "";
    const document = documents.get(path);
    for (const { from, to, insert } of changes) {
      text = text.slice(0, from) + insert + text.slice(to);
      document?.replace(from, to, insert);
    }
    files.set(path, fileSymbols(path, text, document));
  }
  self.postMessage({
    revision: data.revision,
    analysis: analyzeProject(files, data.paths, packages),
    outline: projectOutline(files, data.main),
  } satisfies AnalyzeResponse);
};
