import { useState } from "react";

import { packageInsertion } from "#/lib/editor/symbols/symbols";
import { isMainFileCandidate } from "#/lib/projects/main-file";

import type { useCollaborationFiles } from "./use-collaboration-files";
import type { useDockPanels } from "./use-dock-panels";

/** Changes which file is the main document, and the packages it loads. */
export function useMainDocument({
  writable,
  setMainFile,
  main,
  mainId,
  activePath,
  panels,
  collaboration,
}: {
  writable: boolean;
  /** Writes `[compile] main` to texfolia.toml. */
  setMainFile: (path: string) => Promise<void>;
  main: string | undefined;
  mainId: string | undefined;
  /** The file on screen, which can become the main document. */
  activePath: string | undefined;
  panels: Pick<ReturnType<typeof useDockPanels>, "editor">;
  collaboration: Pick<ReturnType<typeof useCollaborationFiles>, "edit">;
}) {
  const [error, setError] = useState("");
  const canSetMain =
    writable &&
    !!activePath &&
    activePath !== main &&
    isMainFileCandidate(activePath);
  async function setMain() {
    if (!activePath) return;
    setError("");
    try {
      await setMainFile(activePath);
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : "The main document could not be changed. Try again.",
      );
    }
  }

  function addSymbolPackage(packageName: string) {
    if (!writable || !mainId) return;
    const editor = panels.editor(mainId);
    if (editor) {
      editor.addPackage(packageName);
      return;
    }
    collaboration
      .edit(mainId, async (file) => {
        const value = file.text.toString();
        const insertion = packageInsertion(value, packageName);
        if (insertion)
          await file.replace(
            value.slice(0, insertion.from) +
              insertion.insert +
              value.slice(insertion.from),
          );
      })
      .catch((error: unknown) =>
        console.error("Package was not added", { packageName, error }),
      );
  }

  return { error, canSetMain, setMain, addSymbolPackage };
}
