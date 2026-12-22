import type { Diagnostic } from "@texfolia/latex";

import { createWorkerClient } from "#lib/editor/worker-client.ts";

export type LintRequest = { id: number; source: string };
export type LintResponse = { id: number; diagnostics: Diagnostic[] };

const request = createWorkerClient<LintRequest, LintResponse>(
  () =>
    new Worker(new URL("./lint.worker.ts", import.meta.url), {
      type: "module",
    }),
  "The LaTeX linter could not load.",
);

export async function lintSource(source: string) {
  return (await request({ source })).diagnostics;
}
