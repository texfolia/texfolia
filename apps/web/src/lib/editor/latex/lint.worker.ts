import { initLint, lint } from "@texfolia/lint";

import type { LintRequest, LintResponse } from "./linter";

let ready: ReturnType<typeof initLint> | undefined;
self.onmessage = async ({ data }: MessageEvent<LintRequest>) => {
  let diagnostics: LintResponse["diagnostics"] = [];
  try {
    await (ready ??= initLint());
    diagnostics = lint(data.source, { rules: data.rules });
  } catch {
    ready = undefined;
    // Project diagnostics remain available if the lint engine fails to load.
  }
  self.postMessage({ id: data.id, diagnostics } satisfies LintResponse);
};
