import { createMemo, createSignal, onSettled } from "solid-js";

import type { MemberProject } from "~/data/load-project";
import {
  defaultProjectDockLayout,
  filePanel,
  isToolPanelId,
  outputPanel,
  previewPanel,
  toolPanel,
  type ToolPanelId,
  toolPanels,
} from "~/lib/projects/dock-layout";
import { createDockLayoutPersistence } from "~/lib/projects/dock-layout-storage";
import {
  activateDockPanel,
  addDockPanel,
  type DockLayout,
  type DockPanel,
  findDockEmpty,
  findDockGroup,
  keepDockPanel,
  listDockGroups,
  type OpenDockPanelOptions,
  previewDockPanel,
  setDockPanelTitle,
  startDockPanelDrag,
  toggleDockPanel,
} from "~/primitives/dock";

type ProjectFile = MemberProject["documents"][number];
// Tools on one side share a group as tabs. The first opens a split at that
// edge of the dock rather than beside whichever group happens to be active.
// Center tools open as a tab beside the documents.
function toolTarget(layout: DockLayout, id: ToolPanelId): OpenDockPanelOptions {
  const { position, size } = toolPanels[id];
  if (position === "center") return documentTarget(layout);
  const groups = listDockGroups(layout.root);
  const shared = groups.find((group) =>
    group.tabs.some(
      (tab) =>
        tab !== id &&
        isToolPanelId(tab) &&
        toolPanels[tab].position === position,
    ),
  );
  if (shared) return { groupId: shared.id, position: "center" };
  const edge = position === "left" ? groups[0] : groups.at(-1);
  return { groupId: edge?.id, position, size };
}

function initialLayout(data: MemberProject) {
  return defaultProjectDockLayout(data.documents, data.mainFile?.id);
}

function hasDocumentPanel(layout: DockLayout, tabs: readonly string[]) {
  return tabs.some((id) => {
    const panel = layout.panels[id];
    return panel ? !isToolPanelId(panel.component) : false;
  });
}

function documentTarget(layout: DockLayout): OpenDockPanelOptions {
  if (findDockEmpty(layout.root)) return {};
  const active = layout.activeGroupId
    ? findDockGroup(layout.root, layout.activeGroupId)
    : undefined;
  if (active && hasDocumentPanel(layout, active.tabs)) {
    return { groupId: active.id };
  }
  const group = listDockGroups(layout.root).find((candidate) =>
    hasDocumentPanel(layout, candidate.tabs),
  );
  if (group) return { groupId: group.id };
  return { position: "left" };
}

export function createProjectDock(
  data: MemberProject,
  files: () => ProjectFile[],
  filesById: () => ReadonlyMap<string, ProjectFile>,
  mainFile: () => { id: string } | undefined,
) {
  const [compact, setCompact] = createSignal(true);

  const layoutPersistence = createDockLayoutPersistence({
    userId: data.userId,
    projectId: data.id,
  });
  const [layout, setRawLayout] = createSignal<DockLayout>(initialLayout(data));
  function setLayout(next: DockLayout | ((current: DockLayout) => DockLayout)) {
    const updated = setRawLayout((current) =>
      typeof next === "function" ? next(current) : next,
    );
    layoutPersistence.scheduleSave(updated);
    return updated;
  }
  const [fileSelection, setFileSelection] = createSignal<string[]>([]);
  const activePanelId = createMemo(() => layout().activePanelId);
  // Editor tabs follow their file's path as it's renamed or moved.
  const dockLayout = createMemo(() => {
    let next = layout();
    for (const panel of Object.values(next.panels)) {
      const preview = panel.component === "preview";
      const file = filesById().get(
        preview ? panel.id.slice("preview:".length) : panel.id,
      );
      if (!file) continue;
      const title = preview ? `Preview ${file.path}` : file.path;
      if (panel.title !== title)
        next = setDockPanelTitle(next, panel.id, title);
    }
    return next;
  });
  function isToolPanelOpen(id: ToolPanelId) {
    return Boolean(layout().panels[id]);
  }

  function openToolPanel(id: ToolPanelId, groupId?: string) {
    setLayout((current) =>
      addDockPanel(
        current,
        toolPanel(id),
        groupId ? { groupId } : toolTarget(current, id),
      ),
    );
  }
  function toggleToolPanel(id: ToolPanelId) {
    setLayout((current) =>
      toggleDockPanel(current, toolPanel(id), toolTarget(current, id)),
    );
  }
  function dragToolPanel(
    id: ToolPanelId,
    event: PointerEvent,
    el: HTMLElement,
  ) {
    startDockPanelDrag(el, toolPanel(id), event);
  }
  function showPanel(panel: DockPanel, keep = true, groupId?: string) {
    setLayout((current) => {
      if (current.panels[panel.id]) {
        const next = keep ? keepDockPanel(current, panel.id) : current;
        return activateDockPanel(next, panel.id);
      }
      const target = groupId ? { groupId } : documentTarget(current);
      return keep
        ? addDockPanel(current, panel, target)
        : previewDockPanel(current, panel, target);
    });
  }

  function openFile(id: string, keep = false, groupId?: string) {
    const file = filesById().get(id);
    if (file) showPanel(filePanel(file), keep, groupId);
  }

  function dragFile(id: string, event: PointerEvent, el: HTMLElement) {
    const file = filesById().get(id);
    if (file) startDockPanelDrag(el, filePanel(file), event);
  }

  function openOutput(path: string, keep = false) {
    showPanel(outputPanel(path), keep);
  }

  function dragOutput(path: string, event: PointerEvent, el: HTMLElement) {
    startDockPanelDrag(el, outputPanel(path), event);
  }

  function previewSource(id: string) {
    const file = filesById().get(id);
    if (!file) return;
    showPanel(previewPanel(file));
  }

  onSettled(() => {
    const outputPaths = new Set(
      data.initialBuild?.artifacts?.files.map((file) => file.path),
    );
    setRawLayout(
      layoutPersistence.restore({ filesById: filesById(), outputPaths }, () =>
        defaultProjectDockLayout(files(), mainFile()?.id),
      ),
    );
    const flushLayout = () => layoutPersistence.flush();
    window.addEventListener("pagehide", flushLayout);

    const narrow = window.matchMedia("(width < 48rem)");
    function resize() {
      setCompact(narrow.matches);
    }
    resize();
    narrow.addEventListener("change", resize);
    return () => {
      window.removeEventListener("pagehide", flushLayout);
      layoutPersistence.dispose();
      narrow.removeEventListener("change", resize);
    };
  });
  return {
    layout: dockLayout,
    setLayout,
    activePanelId,
    fileSelection,
    setFileSelection,
    compact,
    isToolPanelOpen,
    openToolPanel,
    toggleToolPanel,
    dragToolPanel,
    openFile,
    dragFile,
    openOutput,
    dragOutput,
    previewSource,
    hasOutput: (path: string) => Boolean(layout().panels[outputPanel(path).id]),
    keepFile(id: string) {
      if (layout().panels[id]?.preview)
        setLayout((current) => keepDockPanel(current, id));
    },
  };
}
