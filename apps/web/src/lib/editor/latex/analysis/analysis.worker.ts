import {
  analyzeProject,
  type AnalyzeRequest,
  type AnalyzeResponse,
  type FileSymbols,
  scanFile,
} from "./analysis";
import { projectOutline } from "./outline";
import packages from "./package-commands.json";

const files = new Map<string, FileSymbols>();
const sources = new Map<string, string>();

self.onmessage = ({ data }: MessageEvent<AnalyzeRequest>) => {
  const paths = new Set(data.paths);
  for (const path of sources.keys()) {
    if (!paths.has(path)) {
      sources.delete(path);
      files.delete(path);
    }
  }
  for (const [path, text] of data.updates) {
    sources.set(path, text);
    files.set(path, scanFile(path, text));
  }
  for (const [path, changes] of data.deltas ?? []) {
    let text = sources.get(path) ?? "";
    for (const { from, to, insert } of changes) {
      text = text.slice(0, from) + insert + text.slice(to);
    }
    sources.set(path, text);
    files.set(path, scanFile(path, text));
  }
  self.postMessage({
    revision: data.revision,
    analysis: analyzeProject(files, data.paths, packages),
    outline: projectOutline(sources, data.main),
  } satisfies AnalyzeResponse);
};
