import { CONFIG_FILENAME } from "@texfolia/latex";
import { initLint, parseConfig } from "@texfolia/lint";
import { useEffect } from "react";

import type { TextDelta } from "#lib/editor/latex/analysis/analysis.ts";
import { LatexAnalyzer } from "#lib/editor/latex/analysis/analyzer.ts";

import type { ProjectWorkspaceState } from "./workspace-state.ts";

const indexed = /\.(?:bib|tex|ltx|sty|cls)$/i;

/**
 * Keeps the analysis worker and the parsed `texfolia.toml` up to date with the
 * project's newest text. It listens to the text itself, so that typing renders
 * nothing here.
 */
export function useProjectAnalysis(workspace: ProjectWorkspaceState) {
  useEffect(() => {
    const analyzer = new LatexAnalyzer(
      () =>
        new Worker(
          new URL(
            "../editor/latex/analysis/analysis.worker.ts",
            import.meta.url,
          ),
          { type: "module" },
        ),
    );
    analyzer.open((result) => workspace.analysis.setState(() => result));

    let configText: string | undefined;
    const readConfig = async (text: string) => {
      if (text === configText) return;
      configText = text;
      try {
        await initLint();
        if (text !== configText) return;
        // While the file has mistakes in it, its last valid settings stay.
        const { config } = parseConfig(text, CONFIG_FILENAME);
        workspace.update({ config: config ?? workspace.state.config ?? {} });
      } catch {
        workspace.update({ statusText: "Could not read texfolia.toml" });
      }
    };

    let paths = new Map<string, string>();
    const updateFile = (id: string, changes?: readonly TextDelta[]) => {
      const path = paths.get(id);
      const source = workspace.texts.state[id];
      if (path === undefined || !source) return;
      if (source.open || indexed.test(path))
        analyzer.update(path, source, changes);
      if (path === CONFIG_FILENAME) void readConfig(source.text);
    };
    const updateProject = () => {
      const { nodes, mainFile } = workspace.project;
      const files = nodes.filter(({ kind }) => kind !== "folder");
      paths = new Map(files.map(({ id, path }) => [id, path]));
      analyzer.setProject([...paths.values()], mainFile);
      for (const id of paths.keys()) updateFile(id);
      if (!files.some(({ path }) => path === CONFIG_FILENAME))
        void readConfig("");
    };

    /** Reads the files that show first, then the others that analysis needs. */
    const load = async () => {
      const { nodes } = workspace.project;
      const { panels } = workspace.state.layout;
      try {
        await workspace.loadMissingTexts(
          nodes.filter(
            ({ id, path }) =>
              Object.hasOwn(panels, id) || path === CONFIG_FILENAME,
          ),
        );
        await workspace.loadMissingTexts(
          nodes.filter(({ path }) => indexed.test(path)),
        );
      } catch {
        // The next change to the project, or reconnecting to it, tries again.
      }
    };

    updateProject();
    const texts = workspace.onTextChange(updateFile);
    const project = workspace.onProjectChange(() => {
      updateProject();
      void load();
    });
    void load();
    return () => {
      configText = undefined;
      texts();
      project();
      analyzer.close();
    };
  }, [workspace]);
}
