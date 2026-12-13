import { initLint } from "@texfolia/lint";

import type { AnalyzeRequest } from "#/features/editor/latex/analysis/analysis";
import {
  createProjectAnalysisWorker,
  type PackageCommands,
} from "#/features/editor/latex/analysis/worker";

type AnalysisWorkerMessage =
  | { type: "init"; wasmModule?: WebAssembly.Module }
  | AnalyzeRequest;

const analysis = createProjectAnalysisWorker((response) =>
  self.postMessage(response),
);

// Initialize the Rust/WASM core (using the pre-compiled module from the main
// thread when provided) and load the package catalog in parallel before
// handling queued requests, so the initial analysis runs once with both ready.
let ready = false;
let initStarted = false;
const queued: AnalyzeRequest[] = [];

const packagesReady: Promise<PackageCommands> = fetch(
  `${import.meta.env.BASE_URL}latex-packages.json`,
)
  .then(async (response): Promise<PackageCommands> =>
    response.ok ? response.json() : {},
  )
  .catch(() => ({}));

function startInit(wasmModule?: WebAssembly.Module) {
  if (initStarted) return;
  initStarted = true;
  const wasmReady = initLint(wasmModule ? { wasmModule } : {}).catch(() => {});
  void Promise.all([wasmReady, packagesReady]).then(([, catalog]) => {
    analysis.setPackageCommands(catalog);
    ready = true;
    for (const request of queued) analysis.update(request);
    queued.length = 0;
  });
}

function isInitMessage(
  data: AnalysisWorkerMessage,
): data is { type: "init"; wasmModule?: WebAssembly.Module } {
  return "type" in data && data.type === "init";
}

self.onmessage = ({ data }: MessageEvent<AnalysisWorkerMessage>) => {
  if (isInitMessage(data)) {
    startInit(data.wasmModule);
    return;
  }
  if (!ready) {
    queued.push(data);
    return;
  }
  analysis.update(data);
};
