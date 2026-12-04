import {
  applyConfigEdit,
  type Config,
  CONFIG_FILENAME,
  type ConfigValue,
  editConfig,
  type FileDiagnostic,
} from "@texfolia/latex";
import { initLint, isLintReady, parseConfig } from "@texfolia/lint";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";

import { projectPaths } from "#/lib/projects/paths";
import {
  configValueProblem,
  type LegacyProjectSettings,
  type ProjectSettings,
  projectSettings,
} from "#/lib/projects/project-config";
import type { ProjectNode } from "#/lib/projects/project.functions";
import type { ProjectConfigState } from "#/lib/settings/settings-store";
import { encodeSource } from "#/lib/storage";
import type { FileDrafts } from "#/lib/workspace/file-drafts";
import type { useProjectFiles } from "#/providers/project-files-provider";

const noProblems: FileDiagnostic[] = [];

/** What a new texfolia.toml starts with, before its first key. */
export const newConfigText = `# Texfolia project settings, shared by everyone in this project and read by
# the texfolia command. See https://docs.texfolia.com/settings/#texfoliatoml
`;

/**
 * Whether the WebAssembly core that reads texfolia.toml has loaded. The
 * project route starts loading it, so it's usually ready on first render.
 */
function useConfigParserReady() {
  const [ready, setReady] = useState(isLintReady);
  useEffect(() => {
    if (ready) return;
    let live = true;
    initLint().then(
      () => live && setReady(true),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [ready]);
  return ready;
}

/**
 * The project's texfolia.toml, read from its root as it's edited by the Rust
 * parser the texfolia command uses, and the settings it gives over the
 * project's row. A file that isn't valid gives no config, and its problems
 * point at the mistake. Unknown lint rule codes are warnings: the rest of the
 * config still applies.
 */
export function useToolchainConfig(
  nodes: readonly ProjectNode[],
  drafts: FileDrafts,
  legacy: LegacyProjectSettings,
): {
  id: string | undefined;
  text: string | undefined;
  config: Config | undefined;
  problems: FileDiagnostic[];
  settings: ProjectSettings;
} {
  const id = useMemo(() => {
    for (const [nodeId, path] of projectPaths([...nodes]))
      if (path === CONFIG_FILENAME) return nodeId;
  }, [nodes]);
  const text = useSyncExternalStore(drafts.subscribe, () =>
    id === undefined ? undefined : drafts.get(id)?.value,
  );
  const { formatIndent, formatWrap, formatWidth } = legacy;
  const { spellcheckLanguage, grammarCheck, mainFile, engine } = legacy;
  const ready = useConfigParserReady();
  return useMemo(() => {
    const row = {
      formatIndent,
      formatWrap,
      formatWidth,
      spellcheckLanguage,
      grammarCheck,
      mainFile,
      engine,
    };
    // Until the parser loads, the row's settings apply, as they do with no file.
    if (text === undefined || !ready)
      return {
        id,
        text,
        config: undefined,
        problems: noProblems,
        settings: projectSettings(undefined, row),
      };
    const { config, diagnostics } = parseConfig(text, CONFIG_FILENAME);
    return {
      id,
      text,
      config,
      problems: diagnostics.map((diagnostic) => ({
        ...diagnostic,
        path: CONFIG_FILENAME,
      })),
      settings: projectSettings(config, row),
    };
  }, [
    id,
    text,
    ready,
    formatIndent,
    formatWrap,
    formatWidth,
    spellcheckLanguage,
    grammarCheck,
    mainFile,
    engine,
  ]);
}

/**
 * Edits texfolia.toml for Settings: one key at a time through the file's
 * collaborative document, so collaborators see the change as they would a
 * typed one, and comments and other keys stay as written. Moving the main
 * document in this browser moves `[compile] main` with it.
 */
export function useToolchainConfigEditor({
  toolchain,
  canWrite,
  files,
  drafts,
  edit,
  reveal,
}: {
  toolchain: ReturnType<typeof useToolchainConfig>;
  canWrite: boolean;
  files: ReturnType<typeof useProjectFiles>;
  drafts: FileDrafts;
  edit: (
    id: string,
    run: (file: {
      text: { toString(): string };
      applyEdits: (
        edits: readonly { from: number; to: number; insert: string }[],
      ) => unknown;
    }) => void,
    options?: { latest?: boolean },
  ) => Promise<void>;
  reveal: (path: string) => void;
}): ProjectConfigState {
  const { id, text, config, problems, settings } = toolchain;
  // A file just created opens once its tab can find it.
  const [revealing, setRevealing] = useState(false);
  useEffect(() => {
    if (!revealing || id === undefined) return;
    setRevealing(false);
    reveal(CONFIG_FILENAME);
  }, [revealing, id, reveal]);

  const create = useCallback(
    async (content: string) => {
      const nodes = files.nodes.toArray;
      const root = nodes.find(
        (node) => node.kind === "folder" && node.parentId === null,
      );
      if (!root) throw new Error("This project has no root folder.");
      const created = await files.create({
        kind: "text",
        parentId: root.id,
        name: CONFIG_FILENAME,
        content: encodeSource(new TextEncoder().encode(content)),
      });
      // Its settings apply now, before its saved text loads.
      drafts.set(created.id, { value: content, savedValue: content });
    },
    [files, drafts],
  );

  const editKey = useCallback(
    async (path: readonly string[], value: ConfigValue | undefined) => {
      if (!canWrite)
        throw new Error("You do not have permission to edit this project.");
      if (id === undefined) {
        if (value === undefined) return;
        await create(
          applyConfigEdit(
            newConfigText,
            editConfig(newConfigText, path, value),
          ),
        );
        return;
      }
      await edit(
        id,
        (file) => {
          const current = file.text.toString();
          const change = editConfig(current, path, value);
          if (change)
            file.applyEdits([
              { from: change.from, to: change.to, insert: change.text },
            ]);
        },
        { latest: true },
      );
    },
    [canWrite, id, create, edit],
  );

  const check = useCallback(
    (path: readonly string[], value: ConfigValue | undefined) =>
      configValueProblem(text ?? newConfigText, path, value),
    [text],
  );

  const open = useCallback(async () => {
    if (id !== undefined) {
      reveal(CONFIG_FILENAME);
      return;
    }
    if (!canWrite)
      throw new Error(
        "This project has no texfolia.toml, and you can't add one.",
      );
    await create(newConfigText);
    setRevealing(true);
  }, [id, canWrite, create, reveal]);

  // The main document follows renames and moves made here.
  const main = config?.compile?.main;
  useEffect(() => {
    if (!canWrite || !main) return;
    return files.onMoved((before, after) => {
      for (const [nodeId, path] of before)
        if (path === main) {
          const moved = after.get(nodeId);
          if (moved && moved !== main)
            void editKey(["compile", "main"], moved).catch(() => {});
          return;
        }
    });
  }, [canWrite, main, files, editKey]);

  return useMemo(
    () => ({ text, config, problems, settings, edit: editKey, check, open }),
    [text, config, problems, settings, editKey, check, open],
  );
}
