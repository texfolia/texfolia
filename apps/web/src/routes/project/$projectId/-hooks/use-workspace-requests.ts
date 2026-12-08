import { useRef, useState } from "react";

import { selectionPrompt } from "#/lib/ai/editor";
import type { SyncTexHandle } from "#/lib/editor/latex/synctex";
import { createStore } from "#/lib/external-store";
import type { WorkspaceChrome } from "#/lib/workspace/workspace-layout";
import type { WorkspaceBuild } from "#/lib/workspace/workspace-provider";
import type { SearchRequest } from "#/routes/project/$projectId/-components/project-search";

import type { useDockPanels } from "./use-dock-panels";

/** What the editor asks the panels around it to show. */
export function useWorkspaceRequests({
  activePath,
  panels,
  build,
  stale,
  synctex,
  updateChrome,
}: {
  activePath: string | undefined;
  panels: Pick<
    ReturnType<typeof useDockPanels>,
    "activeEditor" | "openGenerated"
  >;
  build: WorkspaceBuild["build"];
  /** Edits made the PDF out of date, so its positions no longer hold. */
  stale: boolean;
  synctex: SyncTexHandle | null;
  updateChrome: (patch: Partial<WorkspaceChrome>) => void;
}) {
  const [pdfJump, setPdfJump] = useState<WorkspaceBuild["pdfJump"]>(null);
  const [searchRequest, setSearchRequest] = useState<SearchRequest>({
    sequence: 0,
  });
  const synctexRef = useRef(synctex);
  synctexRef.current = synctex;
  const jumpRequest = useRef(0);

  /** Shows a line in the PDF; false when SyncTeX can't now. */
  function revealPdf(path: string, line: number) {
    const pdfPath = build?.artifacts?.pdf;
    if (!synctex || !pdfPath || stale) return false;
    const active = synctex;
    const requestId = ++jumpRequest.current;
    void active.forward(path, line).then((location) => {
      if (
        jumpRequest.current !== requestId ||
        synctexRef.current?.key !== active.key ||
        !location
      )
        return;
      panels.openGenerated(pdfPath, true);
      setPdfJump({ key: active.key, location });
    });
    return true;
  }

  function openSearch() {
    // Seed the query from a single-line selection, like VS Code's Find in Files.
    const editor = panels.activeEditor();
    const range = editor?.selection();
    const selection =
      editor && range && range.from !== range.to
        ? editor.selectedLines().text
        : undefined;
    updateChrome({ rightOpen: true, rightView: "search" });
    setSearchRequest((previous) => ({
      sequence: previous.sequence + 1,
      query: selection && !/[\r\n]/.test(selection) ? selection : undefined,
    }));
  }

  // Kept outside React until a chat takes it.
  const [assistantPrompt] = useState(() => createStore<string | null>(null));
  function askAi(prompt: string) {
    updateChrome({ agentsOpen: true });
    assistantPrompt.set(prompt);
  }
  function askAboutSelection() {
    const editor = panels.activeEditor();
    if (editor && activePath)
      askAi(selectionPrompt(activePath, editor.selectedLines()));
  }

  return {
    pdfJump,
    revealPdf,
    searchRequest,
    openSearch,
    assistantPrompt,
    askAi,
    askAboutSelection,
  };
}
