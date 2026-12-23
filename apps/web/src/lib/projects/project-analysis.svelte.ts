import { CONFIG_FILENAME } from "@texfolia/latex";
import { initLint, parseConfig } from "@texfolia/lint";
import { onMount } from "svelte";

import { LatexAnalyzer } from "#lib/editor/latex/analysis/analyzer.ts";

import type { ProjectWorkspaceState } from "./workspace-state.svelte.ts";

const indexed = /\.(?:bib|tex|ltx|sty|cls)$/i;

/** Keeps the analysis worker fed with the project's newest text. */
export function analyzeProject(workspace: ProjectWorkspaceState) {
  const analyzer = new LatexAnalyzer(
    () =>
      new Worker(
        new URL("../editor/latex/analysis/analysis.worker.ts", import.meta.url),
        { type: "module" },
      ),
  );

  onMount(() => {
    analyzer.open(({ analysis, outline }) => {
      workspace.analysis = analysis;
      workspace.outline = outline;
    });
    return () => analyzer.close();
  });

  $effect(() => {
    const files = workspace.nodes.filter(({ kind }) => kind !== "folder");
    analyzer.setProject(
      files.map(({ path }) => path),
      workspace.mainFile,
    );
    for (const { id, path } of files) {
      const text = indexed.test(path)
        ? workspace.text(id)
        : workspace.openText(id);
      if (text !== undefined) analyzer.update(path, text);
    }
  });

  $effect(() => {
    const file = workspace.nodes.find(({ path }) => path === CONFIG_FILENAME);
    const text = file ? workspace.text(file.id) : "";
    if (text === undefined) return;
    let current = true;
    void initLint().then(
      () => {
        // While the file has mistakes in it, its last valid settings stay.
        if (current)
          workspace.config =
            parseConfig(text, CONFIG_FILENAME).config ?? workspace.config ?? {};
      },
      () => {
        if (current) workspace.statusText = "Could not read texfolia.toml";
      },
    );
    return () => {
      current = false;
    };
  });
}
