import type { AnalyzeRequest } from "@texfolia/latex-analysis";
import {
  createProjectAnalysisWorker,
  type PackageCommands,
} from "@texfolia/latex-analysis/worker";
import { initLint } from "@texfolia/lint";

const analysis = createProjectAnalysisWorker((response) =>
  self.postMessage(response),
);

// Initialize the Rust/WASM core before handling requests so every file uses
// incremental WASM symbol & outline extraction instead of JS regex fallbacks.
let ready = false;
const queued: AnalyzeRequest[] = [];

void initLint()
  .catch(() => {})
  .finally(() => {
    ready = true;
    for (const request of queued) analysis.update(request);
    queued.length = 0;
  });

void fetch(`${import.meta.env.BASE_URL}latex-packages.json`)
  .then(async (response): Promise<PackageCommands> =>
    response.ok ? response.json() : {},
  )
  .then((catalog) => analysis.setPackageCommands(catalog))
  .catch(() => {});

self.onmessage = ({ data }: MessageEvent<AnalyzeRequest>) => {
  if (!ready) {
    queued.push(data);
    return;
  }
  analysis.update(data);
};
