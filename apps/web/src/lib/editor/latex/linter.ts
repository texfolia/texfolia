import type { Diagnostic } from "@texfolia/latex";

import { createWorkerClient } from "#lib/editor/worker-client.ts";

import { createLintWorker } from "./workers";

export type LintRequest = { id: number; source: string };
export type LintResponse = { id: number; diagnostics: Diagnostic[] };

const request = createWorkerClient<LintRequest, LintResponse>(
  createLintWorker,
  "The LaTeX linter could not load.",
);

export async function lintSource(source: string) {
  return (await request({ source })).diagnostics;
}
