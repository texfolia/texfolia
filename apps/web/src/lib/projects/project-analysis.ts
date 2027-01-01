import { CONFIG_FILENAME } from "@texfolia/latex";
import { initLint, parseConfig } from "@texfolia/lint";
import { useEffect } from "react";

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

    const update = () => {
      const { nodes, mainFile } = workspace.project;
      const texts = workspace.texts.state;
      const files = nodes.filter(({ kind }) => kind !== "folder");
      analyzer.setProject(
        files.map(({ path }) => path),
        mainFile,
      );
      for (const { id, path } of files) {
        const source = texts[id];
        if (source && (source.open || indexed.test(path)))
          analyzer.update(path, source.text);
      }
      const config = files.find(({ path }) => path === CONFIG_FILENAME);
      const text = config ? texts[config.id]?.text : "";
      if (text !== undefined) void readConfig(text);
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

    update();
    const texts = workspace.texts.subscribe(update);
    const project = workspace.onProjectChange(() => {
      update();
      void load();
    });
    void load();
    return () => {
      configText = undefined;
      texts.unsubscribe();
      project();
      analyzer.close();
    };
  }, [workspace]);
}
