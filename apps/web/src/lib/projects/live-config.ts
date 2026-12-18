import {
  applyConfigEdit,
  type Config,
  CONFIG_FILENAME,
  type ConfigValue,
  editConfig as editConfigText,
} from "@texfolia/latex";
import { initLint, parseConfig } from "@texfolia/lint";
import { createMemo, createSignal, createEffect } from "solid-js";

import { changeFile } from "~/data/projects/files";
import type { MemberProject } from "~/data/projects/load";
import type { CollaborativeDocuments } from "~/lib/collaboration/documents";
import type { FileDiagnostic } from "~/lib/editor/latex/analysis/analysis";
import { encodeSource } from "~/lib/storage";

/** What a new texfolia.toml starts with, before its first key. */
const newConfigText = `# Texfolia project settings, shared by everyone in this project and read by
# the texfolia command.
`;

export function createLiveConfig(
  data: MemberProject,
  paths: () => ReadonlyMap<string, string>,
  documents: () => CollaborativeDocuments | undefined,
  canWrite: () => boolean,
  setStatus: (message: string) => void,
  refreshFiles: () => Promise<void>,
) {
  const [config, setConfig] = createSignal<Config | undefined>(data.toolchain);
  const [configuredMain, setConfiguredMain] = createSignal(
    data.configuredMainFile,
  );
  const [configProblems, setConfigProblems] = createSignal<FileDiagnostic[]>(
    [],
  );
  const configId = createMemo(() => {
    for (const [id, path] of paths()) if (path === CONFIG_FILENAME) return id;
  });
  let configParse = 0;
  /** Reads texfolia.toml as it now stands, with the parser the CLI uses. */
  async function applyConfigText(text: string) {
    const parse = ++configParse;
    try {
      await initLint();
    } catch {
      setStatus("Could not read texfolia.toml.");
      return;
    }
    if (parse !== configParse) return;
    const { config: next, diagnostics } = parseConfig(text, CONFIG_FILENAME);
    setConfigProblems(
      diagnostics.map((item) => ({ ...item, path: CONFIG_FILENAME })),
    );
    setConfig(next);
    setConfiguredMain(next?.compile?.main ?? null);
  }

  createEffect(
    () => documents() && configId(),
    (id) => {
      const docs = documents();
      if (!docs) return;
      if (!id) {
        configParse++;
        setConfig(undefined);
        setConfigProblems([]);
        setConfiguredMain(null);
        return;
      }
      const release = docs.hold(id);
      const file = docs.get(id);
      if (file?.getStatus().ready) void applyConfigText(file.text.toString());
      return release;
    },
  );

  /**
   * Sets or removes one texfolia.toml key through the file's collaborative
   * document, so collaborators see it as a typed change and comments stay.
   */
  async function editConfig(
    path: readonly string[],
    value: ConfigValue | undefined,
  ) {
    const docs = documents();
    if (!canWrite() || !docs)
      throw new Error("You can't change this project's settings.");
    const id = configId();
    if (id !== undefined) {
      await docs.edit(
        id,
        (file) => {
          const change = editConfigText(file.text.toString(), path, value);
          if (change)
            file.applyEdits([
              { from: change.from, to: change.to, insert: change.text },
            ]);
          void applyConfigText(file.text.toString());
        },
        { latest: true },
      );
      return;
    }
    if (value === undefined) return;
    const root = data.nodes.find((node) => node.parentId === null);
    if (!root) throw new Error("This project has no root folder.");
    const text = applyConfigEdit(
      newConfigText,
      editConfigText(newConfigText, path, value),
    );
    await changeFile({
      type: "create",
      id: crypto.randomUUID(),
      projectId: data.id,
      parentId: root.id,
      name: CONFIG_FILENAME,
      kind: "text",
      content: encodeSource(new TextEncoder().encode(text)),
    });
    void applyConfigText(text);
    await refreshFiles();
  }

  return {
    config,
    configuredMain,
    configProblems,
    editConfig,
    onConfigChange(id: string, value: string) {
      if (id === configId()) void applyConfigText(value);
    },
  };
}
