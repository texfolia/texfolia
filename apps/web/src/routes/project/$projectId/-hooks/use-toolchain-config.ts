import { type Config, CONFIG_FILENAME, parseConfig } from "@texfolia/latex";
import { lintConfigDiagnostics } from "@texfolia/lint";
import { useMemo, useSyncExternalStore } from "react";

import { type LatexProblem, latexProblem } from "#/lib/editor/latex/analysis";
import type { FileDrafts } from "#/lib/workspace/file-drafts";

const noProblems: LatexProblem[] = [];

/**
 * The project's texfolia.toml, read from its root as it's edited. A file
 * that isn't valid gives no config, and its problems point at the mistake.
 * Unknown lint rule codes are warnings: the rest of the config still applies.
 */
export function useToolchainConfig(
  paths: ReadonlyMap<string, string>,
  drafts: FileDrafts,
): { config: Config | undefined; problems: LatexProblem[] } {
  const id = useMemo(() => {
    for (const [nodeId, path] of paths)
      if (path === CONFIG_FILENAME) return nodeId;
  }, [paths]);
  const text = useSyncExternalStore(drafts.subscribe, () =>
    id === undefined ? undefined : drafts.get(id)?.value,
  );
  return useMemo(() => {
    if (text === undefined) return { config: undefined, problems: noProblems };
    const parsed = parseConfig(text, CONFIG_FILENAME);
    const { config } = parsed;
    const diagnostics = config
      ? lintConfigDiagnostics(text, config, CONFIG_FILENAME)
      : parsed.diagnostics;
    return {
      config,
      problems: diagnostics.map((diagnostic) =>
        latexProblem({ ...diagnostic, path: CONFIG_FILENAME }),
      ),
    };
  }, [text]);
}
