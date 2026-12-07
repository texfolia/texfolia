import type { DockviewApi } from "dockview-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { scratchpadId } from "#/lib/collaboration/protocol";
import type { EditorHandle } from "#/lib/editor/handle";
import type { EditorCommand } from "#/lib/editor/position";
import { createStore } from "#/lib/external-store";
import { projectPaths } from "#/lib/projects/paths";
import type { ProjectNode } from "#/lib/projects/project.functions";
import { hasSourcePreview } from "#/lib/storage";
import type { useProjectFiles } from "#/lib/workspace/project-files-provider";
import {
  isEditorComponent,
  restoreWorkspaceDock,
} from "#/lib/workspace/workspace-layout";
import type { FileState, Workspace } from "#/lib/workspace/workspace-provider";
import type { MarkdownPreviewParams } from "#/routes/project/$projectId/-components/markdown-preview";

export type FilePanelParams = {
  node: ProjectNode;
  preview: boolean;
  /** Unsaved changes. The tab shows a dot in its close button's place. */
  dirty?: boolean;
};
export type Cursor = { id: string; line: number; column: number };

export const scratchpadTitle = "Scratchpad";

const markdownId = (id: string) => `markdown:${id}`;
const isPdfPath = (path: string) => /\.pdf$/i.test(path);
const isPreviewGroupComponent = (component: string, id: string) =>
  component === "markdown" ||
  (component === "generated" && isPdfPath(id.slice(4)));

/**
 * The dock of editor, generated-file and preview tabs. One unpinned tab at a
 * time is a preview that the next opened file replaces, like VS Code.
 */
export function useDockPanels({
  files,
  nodes,
  paths,
  drafts,
  ready,
  mainId,
  updateAnalysis,
  onCloseGenerated,
}: {
  files: ReturnType<typeof useProjectFiles>;
  nodes: ProjectNode[];
  paths: ReadonlyMap<string, string>;
  drafts: Map<string, FileState>;
  ready: boolean;
  /** The main document, which a project opens with the first time. */
  mainId: string | undefined;
  /** Reports a file's text to the LaTeX analysis. */
  updateAnalysis: (path: string, value: string) => void;
  /** Called when a generated file tab is closed. */
  onCloseGenerated?: (path: string) => void;
}) {
  const api = useRef<DockviewApi | null>(null);
  const previewId = useRef<string | null>(null);
  const subscriptions = useRef<Array<{ dispose: () => void }>>([]);
  const editors = useRef(new Map<string, EditorHandle>());
  const commands = useRef(new Map<string, (command: EditorCommand) => void>());
  // Files and build files by when they were last shown, latest first.
  const recent = useRef<string[]>([]);
  const positions = useRef(new Map<string, { line: number; column: number }>());
  const previousPaths = useRef(paths);
  const onCloseGeneratedRef = useRef(onCloseGenerated);
  onCloseGeneratedRef.current = onCloseGenerated;
  // Kept apart from the drafts, which search, analysis and saving cover.
  const scratchpadSource = useRef("");
  const [activeId, setActiveId] = useState<string>();
  const [openGeneratedPaths, setOpenGeneratedPaths] = useState<
    ReadonlySet<string>
  >(() => new Set());
  // The active tab's cursor. Not state: only the status bar shows it, and it
  // moves with every keystroke.
  const [cursor] = useState(() => createStore<Cursor | undefined>(undefined));
  const [jump, setJump] = useState<Workspace["jump"]>();
  const nodesById = useMemo(
    () => new Map(nodes.map((node) => [node.id, node])),
    [nodes],
  );
  const idsByPath = useMemo(
    () => new Map([...paths].map(([id, path]) => [path, id])),
    [paths],
  );

  const registerEditor = useCallback(
    (id: string, view: EditorHandle | null) => {
      if (view) editors.current.set(id, view);
      else editors.current.delete(id);
    },
    [],
  );
  const registerCommands = useCallback(
    (id: string, run: ((command: EditorCommand) => void) | null) => {
      if (run) commands.current.set(id, run);
      else commands.current.delete(id);
    },
    [],
  );
  const reportCursor = useCallback(
    (id: string, position: { line: number; column: number }) => {
      positions.current.set(id, position);
      if (api.current?.activePanel?.id !== id) return;
      const previous = cursor.get();
      if (
        previous?.id !== id ||
        previous.line !== position.line ||
        previous.column !== position.column
      )
        cursor.set({ id, ...position });
    },
    [cursor],
  );

  const isDirty = useCallback(
    (id: string) => {
      const draft = drafts.get(id);
      return Boolean(draft && draft.value !== draft.savedValue);
    },
    [drafts],
  );
  /**
   * Marks a file's tab when its text differs from the saved copy. The mark
   * is a parameter, not part of the title, so the tab keeps its width.
   */
  function refreshTitle(id: string) {
    const panel = api.current?.getPanel(id);
    const dirty = isDirty(id);
    if (panel && panel.params?.dirty !== dirty)
      panel.api.updateParameters({ dirty });
  }
  function showMarkdownSource(id: string, source: string) {
    api.current?.getPanel(markdownId(id))?.api.updateParameters({ source });
  }

  // Renamed or moved files update their tabs and analysis paths.
  useEffect(() => {
    if (!ready) return;
    for (const node of nodes) {
      const path = paths.get(node.id);
      if (!path || previousPaths.current.get(node.id) === path) continue;
      const draft = drafts.get(node.id);
      if (draft) updateAnalysis(path, draft.value);
      const panel = api.current?.getPanel(node.id);
      panel?.api.updateParameters({ node });
      panel?.api.setTitle(node.name);
      api.current
        ?.getPanel(markdownId(node.id))
        ?.api.setTitle(`Preview: ${node.name}`);
    }
    previousPaths.current = paths;
  }, [nodes, paths, ready, updateAnalysis, drafts]);

  useEffect(
    () => () => {
      api.current = null;
      subscriptions.current.forEach((subscription) => subscription.dispose());
    },
    [],
  );

  /** A document's current text, for its Markdown preview. */
  function sourceOf(id: string) {
    return id === scratchpadId
      ? scratchpadSource.current
      : (drafts.get(id)?.value ?? "");
  }
  function showScratchpad(source: string) {
    scratchpadSource.current = source;
    showMarkdownSource(scratchpadId, source);
  }

  function keepOpen(id: string) {
    if (previewId.current !== id) return;
    previewId.current = null;
    api.current?.getPanel(id)?.api.updateParameters({ preview: false });
  }

  function openMarkdownPreview(id: string) {
    const dock = api.current;
    const name =
      id === scratchpadId ? scratchpadTitle : nodesById.get(id)?.name;
    if (!dock || !name || (id !== scratchpadId && !hasSourcePreview(name)))
      return;
    keepOpen(id);
    const existing = dock.getPanel(markdownId(id));
    if (existing) {
      existing.api.setActive();
      return;
    }
    const reference = dock.panels.find((panel) =>
      isPreviewGroupComponent(panel.api.component, panel.id),
    );
    dock.addPanel<MarkdownPreviewParams>({
      id: markdownId(id),
      component: "markdown",
      title: `Preview: ${name}`,
      params: { source: sourceOf(id) },
      position: reference
        ? { referencePanel: reference.id, direction: "within" }
        : { referencePanel: id, direction: "right" },
    });
  }

  function openFile(node: ProjectNode, permanent: boolean) {
    const created = files.createdTextSources.get(node.id);
    if (created !== undefined) {
      drafts.set(node.id, { value: created, savedValue: created });
      files.createdTextSources.delete(node.id);
      const path =
        paths.get(node.id) ??
        projectPaths([
          ...nodes.filter((existing) => existing.id !== node.id),
          node,
        ]).get(node.id);
      if (path) updateAnalysis(path, created);
    }
    const dock = api.current;
    if (!dock) return;
    const existing = dock.getPanel(node.id);
    if (existing) {
      if (permanent) keepOpen(node.id);
      existing.api.setActive();
      return;
    }
    const previewCandidate = previewId.current
      ? dock.getPanel(previewId.current)
      : undefined;
    const preview =
      previewCandidate &&
      !isPreviewGroupComponent(
        previewCandidate.api.component,
        previewCandidate.id,
      )
        ? previewCandidate
        : undefined;
    const reference =
      preview ??
      dock.panels.find((panel) => isEditorComponent(panel.api.component));
    const previewPanel = dock.panels.find((panel) =>
      isPreviewGroupComponent(panel.api.component, panel.id),
    );
    dock.addPanel<FilePanelParams>({
      id: node.id,
      component: "editor",
      tabComponent: "file",
      title: node.name,
      params: { node, preview: !permanent, dirty: isDirty(node.id) },
      position: reference
        ? { referencePanel: reference.id, direction: "within" }
        : previewPanel
          ? { referencePanel: previewPanel.id, direction: "left" }
          : undefined,
    });
    if (!permanent) {
      previewId.current = node.id;
      if (preview) dock.removePanel(preview);
    }
  }

  function openScratchpad() {
    const dock = api.current;
    if (!dock) return;
    const existing = dock.getPanel(scratchpadId);
    if (existing) {
      existing.api.setActive();
      return;
    }
    const reference = dock.panels.find((panel) =>
      isEditorComponent(panel.api.component),
    );
    const previewPanel = dock.panels[0];
    dock.addPanel({
      id: scratchpadId,
      component: "scratchpad",
      tabComponent: "file",
      title: scratchpadTitle,
      params: {},
      position: reference
        ? { referencePanel: reference.id, direction: "within" }
        : previewPanel
          ? { referencePanel: previewPanel.id, direction: "left" }
          : undefined,
    });
  }

  function openGenerated(
    path: string,
    permanent = false,
    options?: { inactive?: boolean },
  ) {
    const dock = api.current;
    if (!dock) return;
    const id = `out:${path}`;
    const existing = dock.getPanel(id);
    if (existing) {
      if (permanent) keepOpen(id);
      if (!options?.inactive) existing.api.setActive();
      return;
    }
    if (isPdfPath(path)) {
      const previewGroup = dock.panels.find((panel) =>
        isPreviewGroupComponent(panel.api.component, panel.id),
      );
      const editorPanel =
        (dock.activePanel && isEditorComponent(dock.activePanel.api.component)
          ? dock.activePanel
          : undefined) ??
        dock.panels.find((panel) => isEditorComponent(panel.api.component));
      dock.addPanel({
        id,
        component: "generated",
        tabComponent: "file",
        title: path.split("/").at(-1) ?? path,
        params: { path, preview: false },
        inactive: options?.inactive,
        position: previewGroup
          ? { referencePanel: previewGroup.id, direction: "within" }
          : editorPanel
            ? { referencePanel: editorPanel.id, direction: "right" }
            : undefined,
      });
      return;
    }
    const previewCandidate = previewId.current
      ? dock.getPanel(previewId.current)
      : undefined;
    const preview =
      previewCandidate &&
      !isPreviewGroupComponent(
        previewCandidate.api.component,
        previewCandidate.id,
      )
        ? previewCandidate
        : undefined;
    const reference =
      preview ??
      dock.panels.find(
        (panel) =>
          isEditorComponent(panel.api.component) ||
          (panel.api.component === "generated" &&
            !isPreviewGroupComponent(panel.api.component, panel.id)),
      );
    dock.addPanel({
      id,
      component: "generated",
      tabComponent: "file",
      title: path.split("/").at(-1) ?? path,
      params: { path, preview: !permanent },
      inactive: options?.inactive,
      position: reference
        ? { referencePanel: reference.id, direction: "within" }
        : undefined,
    });
    if (!permanent) {
      previewId.current = id;
      if (preview) dock.removePanel(preview);
    }
  }

  function closeGenerated(path: string) {
    const dock = api.current;
    const panel = dock?.getPanel(`out:${path}`);
    if (dock && panel) dock.removePanel(panel);
  }

  function reveal(path: string, line = 1, column?: number, length?: number) {
    const id = idsByPath.get(path);
    const node = id === undefined ? undefined : nodesById.get(id);
    if (!node) return;
    openFile(node, true);
    setJump({ id: node.id, line, column, length });
  }
  function revealRange(nodeId: string, range: { from: number; to: number }) {
    const node = nodesById.get(nodeId);
    if (!node) return;
    openFile(node, true);
    setJump({ id: node.id, line: 1, range });
  }

  function closeTabs(id: string, mode: "one" | "others" | "all" | "right") {
    const dock = api.current;
    const panel = dock?.getPanel(id);
    if (!dock || !panel) return;
    const group = [...panel.group.panels];
    const index = group.findIndex((panel) => panel.id === id);
    const targets =
      mode === "all"
        ? group
        : mode === "others"
          ? group.filter((panel) => panel.id !== id)
          : mode === "right"
            ? group.slice(index + 1)
            : [panel];
    for (const target of targets) dock.removePanel(target);
  }

  function cycleTab(direction: number) {
    const panels =
      api.current?.panels.filter((panel) =>
        isEditorComponent(panel.api.component),
      ) ?? [];
    const activePanel = api.current?.activePanel;
    const currentId =
      activePanel && isEditorComponent(activePanel.api.component)
        ? activePanel.id
        : activeId;
    const index = panels.findIndex((panel) => panel.id === currentId);
    panels[
      (index + direction + panels.length) % panels.length
    ]?.api.setActive();
  }

  /**
   * Subscribes to the dock and restores the saved layout, or opens the main
   * file when there is none.
   */
  function restore(
    dock: DockviewApi,
    saved: unknown,
    onLayoutChange: () => void,
  ) {
    subscriptions.current.forEach((subscription) => subscription.dispose());
    subscriptions.current = [
      dock.onDidActivePanelChange(({ panel }) => {
        if (
          panel &&
          (isEditorComponent(panel.api.component) ||
            panel.api.component === "generated")
        )
          setActiveId(panel.id);
        if (panel)
          recent.current = [
            panel.id,
            ...recent.current.filter((id) => id !== panel.id),
          ];
        if (panel) {
          const position = positions.current.get(panel.id);
          cursor.set(position ? { id: panel.id, ...position } : undefined);
        }
      }),
      dock.onDidLayoutChange(onLayoutChange),
      dock.onDidAddPanel((panel) => {
        if (panel.id.startsWith("out:"))
          setOpenGeneratedPaths((previous) => {
            const path = panel.id.slice(4);
            if (previous.has(path)) return previous;
            const next = new Set(previous);
            next.add(path);
            return next;
          });
      }),
      dock.onDidRemovePanel((panel) => {
        if (previewId.current === panel.id) previewId.current = null;
        if (panel.id.startsWith("out:")) {
          const path = panel.id.slice(4);
          setOpenGeneratedPaths((previous) => {
            if (!previous.has(path)) return previous;
            const next = new Set(previous);
            next.delete(path);
            return next;
          });
          onCloseGeneratedRef.current?.(path);
        }
        setActiveId((previous) =>
          previous === panel.id ? undefined : previous,
        );
      }),
    ];
    const first =
      (mainId === undefined ? undefined : nodesById.get(mainId)) ??
      nodes.find((node) => node.kind === "text");
    if (!restoreWorkspaceDock(dock, saved, nodes) && first) {
      openFile(first, true);
      dock.getPanel(first.id)?.api.setActive();
    }
    const restoredGenerated = new Set<string>();
    for (const panel of dock.panels) {
      if (panel.id.startsWith("out:")) restoredGenerated.add(panel.id.slice(4));
      if (panel.api.component === "markdown")
        panel.api.updateParameters({
          source: sourceOf(panel.id.slice("markdown:".length)),
        });
      if (panel.params?.preview === true) {
        if (previewId.current)
          dock
            .getPanel(previewId.current)
            ?.api.updateParameters({ preview: false });
        previewId.current = panel.id;
      }
    }
    setOpenGeneratedPaths(restoredGenerated);
  }

  return {
    api,
    connect(dock: DockviewApi) {
      api.current = dock;
    },
    activeId,
    openGeneratedPaths,
    recentIds: () => recent.current,
    cursor,
    jump,
    activeEditor: () => (activeId ? editors.current.get(activeId) : undefined),
    editor: (id: string) => editors.current.get(id),
    runCommand(command: EditorCommand) {
      if (activeId) commands.current.get(activeId)?.(command);
    },
    registerEditor,
    registerCommands,
    reportCursor,
    refreshTitle,
    showMarkdownSource,
    showScratchpad,
    keepOpen,
    openFile,
    openGenerated,
    closeGenerated,
    openScratchpad,
    openMarkdownPreview,
    reveal,
    revealRange,
    closeTabs,
    cycleTab,
    restore,
  };
}
