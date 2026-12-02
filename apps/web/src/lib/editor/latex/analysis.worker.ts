import type { AnalyzeRequest } from "@texfolia/latex-analysis";
import {
  createProjectAnalysisWorker,
  type PackageCommands,
} from "@texfolia/latex-analysis/worker";

const analysis = createProjectAnalysisWorker((response) =>
  self.postMessage(response),
);

void fetch(`${import.meta.env.BASE_URL}latex-packages.json`)
  .then(async (response): Promise<PackageCommands> =>
    response.ok ? response.json() : {},
  )
  .then((catalog) => analysis.setPackageCommands(catalog))
  .catch(() => {});

self.onmessage = ({ data }: MessageEvent<AnalyzeRequest>) =>
  analysis.update(data);
