import type { Diagnostic } from "@texfolia/latex";
import type { LintOptions } from "@texfolia/lint";

import { createWorkerClient } from "#lib/editor/worker-client.ts";

export type LintRequest = {
  id: number;
  source: string;
  /** The levels in the project's `[lint.rules]`. */
  rules: LintOptions["rules"];
};
export type LintResponse = { id: number; diagnostics: Diagnostic[] };

const request = createWorkerClient<LintRequest, LintResponse>(
  () =>
    new Worker(new URL("./lint.worker.ts", import.meta.url), {
      type: "module",
    }),
  "The LaTeX linter could not load.",
);

export async function lintSource(source: string, rules: LintOptions["rules"]) {
  return (await request({ source, rules })).diagnostics;
}
