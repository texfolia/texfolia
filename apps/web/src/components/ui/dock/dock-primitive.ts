import {
  announce,
  bindDrag,
  bindDragPreview,
  createChange,
  definePrimitive,
  dragThreshold,
  type ChangeDetails,
  type DragPreview,
} from "@ui-sdk/core";

export type DockOrientation = "horizontal" | "vertical";
export type DockDropZone = "center" | "left" | "right" | "top" | "bottom";
export type DockSplitDirection = "left" | "right" | "top" | "bottom";

export type DockPanel = {
  id: string;
  component: string;
  title: string;
  preview?: boolean;
  params?: Record<string, unknown>;
};

export type DockGroupNode = {
  type: "group";
  id: string;
  tabs: string[];
  activeTab: string | null;
};

export type DockSplitNode = {
  type: "split";
  id: string;
  orientation: DockOrientation;
  children: DockNode[];
  sizes: number[];
};

export type DockEmptyNode = {
  type: "empty";
  id: string;
};

export type DockNode = DockGroupNode | DockSplitNode | DockEmptyNode;

export type DockLayout = {
  version: 1;
  root: DockNode | null;
  panels: Record<string, DockPanel>;
  activeGroupId: string | null;
  activePanelId: string | null;
};

export type DockChangeReason =
  | "open"
  | "close"
  | "activate"
  | "move"
  | "split"
  | "resize"
  | "rename"
  | "restore"
  | "imperative";

export type DockDropTarget = {
  groupId: string;
  zone: DockDropZone;
};

export type OpenDockPanelOptions = {
  groupId?: string;
  position?: DockDropZone;
  index?: number;
  activate?: boolean;
  size?: number;
};

export type DockOptions = {
  layout?: DockLayout;
  defaultLayout?: DockLayout;
  onLayoutChange?: (
    layout: DockLayout,
    details: ChangeDetails<DockChangeReason>,
  ) => void;
  onActivePanelChange?: (panelId: string | null) => void;
};

/** The event a drag source outside the dock sends to drag a panel into it. */
const panelDragEvent = "dock:panel-drag";

type PanelDragDetail = { panel: DockPanel; event: PointerEvent };

/**
 * Drags a panel into the dock from outside it, such as a file from a tree.
 * The dock opens the panel where it's dropped, or moves it when it's open.
 */
export function startDockPanelDrag(
  el: HTMLElement,
  panel: DockPanel,
  event: PointerEvent,
) {
  el.dispatchEvent(
    new CustomEvent<PanelDragDetail>(panelDragEvent, {
      bubbles: true,
      detail: { panel, event },
    }),
  );
}

export function createEmptyDockLayout(): DockLayout {
  return {
    version: 1,
    root: null,
    panels: {},
    activeGroupId: null,
    activePanelId: null,
  };
}

function collectNodeIds(node: DockNode | null, ids = new Set<string>()) {
  if (!node) return ids;
  ids.add(node.id);
  if (node.type === "split") {
    for (const child of node.children) collectNodeIds(child, ids);
  }
  return ids;
}

function nextNodeId(root: DockNode | null, prefix: "g" | "s" | "e"): string {
  const existing = collectNodeIds(root);
  let n = 1;
  while (existing.has(`${prefix}-${n}`)) n += 1;
  return `${prefix}-${n}`;
}

export function listDockGroups(node: DockNode | null): DockGroupNode[] {
  if (!node || node.type === "empty") return [];
  if (node.type === "group") return [node];
  return node.children.flatMap((child) => listDockGroups(child));
}

function listDockDropTargets(
  node: DockNode | null,
): (DockGroupNode | DockEmptyNode)[] {
  if (!node) return [];
  if (node.type === "group" || node.type === "empty") return [node];
  return node.children.flatMap((child) => listDockDropTargets(child));
}

export function findDockGroup(
  node: DockNode | null,
  groupId: string,
): DockGroupNode | undefined {
  if (!node || node.type === "empty") return undefined;
  if (node.type === "group") return node.id === groupId ? node : undefined;
  for (const child of node.children) {
    const found = findDockGroup(child, groupId);
    if (found) return found;
  }
  return undefined;
}

export function findDockGroupByPanel(
  node: DockNode | null,
  panelId: string,
): DockGroupNode | undefined {
  if (!node || node.type === "empty") return undefined;
  if (node.type === "group") {
    return node.tabs.includes(panelId) ? node : undefined;
  }
  for (const child of node.children) {
    const found = findDockGroupByPanel(child, panelId);
    if (found) return found;
  }
  return undefined;
}

export function findDockEmpty(
  node: DockNode | null,
  id?: string,
): DockEmptyNode | undefined {
  if (!node || node.type === "group") return undefined;
  if (node.type === "empty")
    return id === undefined || node.id === id ? node : undefined;
  for (const child of node.children) {
    const found = findDockEmpty(child, id);
    if (found) return found;
  }
  return undefined;
}

function normalizeSizes(sizes: number[], count: number): number[] {
  if (count <= 0) return [];
  if (sizes.length !== count) {
    const equal = 100 / count;
    return Array.from({ length: count }, () => equal);
  }
  const positive = sizes.map((size) =>
    Number.isFinite(size) && size > 0 ? size : 0,
  );
  const total = positive.reduce((sum, size) => sum + size, 0);
  if (total <= 0) {
    const equal = 100 / count;
    return Array.from({ length: count }, () => equal);
  }
  return positive.map((size) => (size / total) * 100);
}

function normalizeNode(
  node: DockNode | null,
  panels: Record<string, DockPanel>,
  seenPanels: Set<string>,
): DockNode | null {
  if (!node) return null;
  if (node.type === "empty") return node;
  if (node.type === "group") {
    const tabs: string[] = [];
    for (const tabId of node.tabs) {
      if (
        Object.hasOwn(panels, tabId) &&
        panels[tabId] &&
        !seenPanels.has(tabId)
      ) {
        seenPanels.add(tabId);
        tabs.push(tabId);
      }
    }
    if (tabs.length === 0) return null;
    const activeTab =
      node.activeTab && tabs.includes(node.activeTab)
        ? node.activeTab
        : tabs[0]!;
    return { type: "group", id: node.id, tabs, activeTab };
  }

  const children: DockNode[] = [];
  const rawSizes: number[] = [];
  const inputSizes = normalizeSizes(node.sizes, node.children.length);
  for (let i = 0; i < node.children.length; i += 1) {
    const normalized = normalizeNode(node.children[i]!, panels, seenPanels);
    if (!normalized) continue;
    if (
      normalized.type === "split" &&
      normalized.orientation === node.orientation
    ) {
      const parentShare = inputSizes[i]!;
      const childSizes = normalizeSizes(
        normalized.sizes,
        normalized.children.length,
      );
      for (let j = 0; j < normalized.children.length; j += 1) {
        children.push(normalized.children[j]!);
        rawSizes.push((parentShare * childSizes[j]!) / 100);
      }
    } else {
      children.push(normalized);
      rawSizes.push(inputSizes[i]!);
    }
  }
  if (children.length === 0) return null;
  if (children.every((child) => child.type === "empty")) return null;
  if (children.length === 1) return children[0]!;
  return {
    type: "split",
    id: node.id,
    orientation: node.orientation,
    children,
    sizes: normalizeSizes(rawSizes, children.length),
  };
}

export function normalizeDockLayout(layout: DockLayout): DockLayout {
  const seenPanels = new Set<string>();
  const root = normalizeNode(layout.root, layout.panels, seenPanels);
  const panels: Record<string, DockPanel> = {};
  for (const id of seenPanels) {
    const panel = Object.hasOwn(layout.panels, id)
      ? layout.panels[id]
      : undefined;
    if (panel) panels[id] = panel;
  }
  const groups = listDockGroups(root);
  if (groups.length === 0) return createEmptyDockLayout();
  const activeGroup =
    groups.find((group) => group.id === layout.activeGroupId) ??
    (layout.activePanelId
      ? groups.find((group) => group.tabs.includes(layout.activePanelId!))
      : undefined) ??
    groups[0]!;
  const activePanelId =
    layout.activePanelId && activeGroup.tabs.includes(layout.activePanelId)
      ? layout.activePanelId
      : activeGroup.activeTab;
  return {
    version: 1,
    root,
    panels,
    activeGroupId: activeGroup.id,
    activePanelId,
  };
}

function mapNode(
  node: DockNode | null,
  visit: (current: DockNode) => DockNode,
): DockNode | null {
  if (!node) return null;
  if (node.type === "split") {
    const mapped: DockSplitNode = {
      ...node,
      children: node.children.map((child) => mapNode(child, visit)!),
    };
    return visit(mapped);
  }
  return visit(node);
}

function insertIntoGroup(
  root: DockNode | null,
  groupId: string,
  panelId: string,
  zone: DockDropZone,
  index?: number,
  size?: number,
): { root: DockNode; groupId: string } {
  const splitSize = size !== undefined ? Math.max(15, Math.min(85, size)) : 50;

  if (!root) {
    const newGroupId = nextNodeId(null, "g");
    const newGroup: DockGroupNode = {
      type: "group",
      id: newGroupId,
      tabs: [panelId],
      activeTab: panelId,
    };
    if (zone === "center") {
      return { root: newGroup, groupId: newGroupId };
    }
    const orientation: DockOrientation =
      zone === "left" || zone === "right" ? "horizontal" : "vertical";
    const before = zone === "left" || zone === "top";
    const emptyNode: DockEmptyNode = {
      type: "empty",
      id: nextNodeId(newGroup, "e"),
    };
    const splitId = nextNodeId(newGroup, "s");
    return {
      root: {
        type: "split",
        id: splitId,
        orientation,
        children: before ? [newGroup, emptyNode] : [emptyNode, newGroup],
        sizes: before
          ? [splitSize, 100 - splitSize]
          : [100 - splitSize, splitSize],
      },
      groupId: newGroupId,
    };
  }

  const targetEmpty = findDockEmpty(root, groupId);
  if (targetEmpty) {
    const newGroupId = nextNodeId(root, "g");
    const newGroup: DockGroupNode = {
      type: "group",
      id: newGroupId,
      tabs: [panelId],
      activeTab: panelId,
    };
    if (zone === "center") {
      const nextRoot = mapNode(root, (node) =>
        node.type === "empty" && node.id === targetEmpty.id ? newGroup : node,
      )!;
      return { root: nextRoot, groupId: newGroupId };
    }
    const orientation: DockOrientation =
      zone === "left" || zone === "right" ? "horizontal" : "vertical";
    const before = zone === "left" || zone === "top";
    const splitId = nextNodeId(root, "s");
    const nextRoot = mapNode(root, (node) =>
      node.type === "empty" && node.id === targetEmpty.id
        ? {
            type: "split",
            id: splitId,
            orientation,
            children: before ? [newGroup, node] : [node, newGroup],
            sizes: before
              ? [splitSize, 100 - splitSize]
              : [100 - splitSize, splitSize],
          }
        : node,
    )!;
    return { root: nextRoot, groupId: newGroupId };
  }

  if (zone === "center") {
    const nextRoot = mapNode(root, (node) => {
      if (node.type !== "group" || node.id !== groupId) return node;
      const tabs = node.tabs.filter((id) => id !== panelId);
      const insertAt =
        index === undefined
          ? tabs.length
          : Math.max(0, Math.min(index, tabs.length));
      tabs.splice(insertAt, 0, panelId);
      return { ...node, tabs, activeTab: panelId };
    })!;
    return { root: nextRoot, groupId };
  }

  const orientation: DockOrientation =
    zone === "left" || zone === "right" ? "horizontal" : "vertical";
  const before = zone === "left" || zone === "top";
  const newGroupId = nextNodeId(root, "g");
  const newSplitId = nextNodeId(root, "s");
  const newGroup: DockGroupNode = {
    type: "group",
    id: newGroupId,
    tabs: [panelId],
    activeTab: panelId,
  };
  const sizes = before
    ? [splitSize, 100 - splitSize]
    : [100 - splitSize, splitSize];
  const nextRoot = mapNode(root, (node) => {
    if (node.type !== "group" || node.id !== groupId) return node;
    return {
      type: "split",
      id: newSplitId,
      orientation,
      children: before ? [newGroup, node] : [node, newGroup],
      sizes,
    };
  })!;
  return { root: nextRoot, groupId: newGroupId };
}

export function keepDockPanel(layout: DockLayout, id: string): DockLayout {
  const panel = layout.panels[id];
  if (!panel?.preview) return layout;
  return {
    ...layout,
    panels: { ...layout.panels, [id]: { ...panel, preview: false } },
  };
}

export function previewDockPanel(
  layout: DockLayout,
  panel: DockPanel,
  options: OpenDockPanelOptions = {},
): DockLayout {
  if (layout.panels[panel.id]) return activateDockPanel(layout, panel.id);
  const fillsEmpty = !options.groupId && Boolean(findDockEmpty(layout.root));
  const replacesInGroup =
    !fillsEmpty && (!options.position || options.position === "center");
  const targetGroupId =
    options.groupId && findDockGroup(layout.root, options.groupId)
      ? options.groupId
      : layout.activeGroupId;
  const group =
    replacesInGroup && targetGroupId
      ? findDockGroup(layout.root, targetGroupId)
      : undefined;
  const prior = group?.tabs.find((id) => layout.panels[id]?.preview);
  // Insert first so replacing the only tab preserves the group and split sizes.
  const next = addDockPanel(
    layout,
    { ...panel, preview: true },
    {
      ...options,
      index: options.index ?? (prior ? group?.tabs.indexOf(prior) : undefined),
    },
  );
  return prior ? removeDockPanel(next, prior) : next;
}

export function addDockPanel(
  layout: DockLayout,
  panel: DockPanel,
  options: OpenDockPanelOptions = {},
): DockLayout {
  const existingGroup = findDockGroupByPanel(layout.root, panel.id);
  if (existingGroup) {
    return activateDockPanel(
      {
        ...layout,
        panels: { ...layout.panels, [panel.id]: panel },
      },
      panel.id,
    );
  }
  const groups = listDockGroups(layout.root);
  const emptySlot = findDockEmpty(layout.root);
  const targetGroupId =
    options.groupId &&
    (findDockGroup(layout.root, options.groupId) ||
      findDockEmpty(layout.root, options.groupId))
      ? options.groupId
      : (emptySlot?.id ?? layout.activeGroupId ?? groups[0]?.id ?? "");
  const inserted = insertIntoGroup(
    layout.root,
    targetGroupId,
    panel.id,
    options.position ?? "center",
    options.index,
    options.size,
  );
  const activate = options.activate ?? true;
  return normalizeDockLayout({
    version: 1,
    root: inserted.root,
    panels: { ...layout.panels, [panel.id]: panel },
    activeGroupId: activate
      ? inserted.groupId
      : (layout.activeGroupId ?? inserted.groupId),
    activePanelId: activate ? panel.id : (layout.activePanelId ?? panel.id),
  });
}

export function toggleDockPanel(
  layout: DockLayout,
  panel: DockPanel,
  options: OpenDockPanelOptions = {},
): DockLayout {
  if (layout.panels[panel.id]) return removeDockPanel(layout, panel.id);
  return addDockPanel(layout, panel, options);
}

export function removeDockPanel(
  layout: DockLayout,
  panelId: string,
): DockLayout {
  if (!layout.panels[panelId]) return layout;
  const group = findDockGroupByPanel(layout.root, panelId);
  let nextActiveTab: string | null = null;
  if (group) {
    const index = group.tabs.indexOf(panelId);
    const remaining = group.tabs.filter((id) => id !== panelId);
    if (remaining.length > 0) {
      nextActiveTab =
        group.activeTab === panelId
          ? (remaining[index] ?? remaining[index - 1] ?? remaining[0]!)
          : group.activeTab;
    }
  }
  const nextPanels = { ...layout.panels };
  delete nextPanels[panelId];
  const nextRoot = mapNode(layout.root, (node) => {
    if (node.type !== "group" || !node.tabs.includes(panelId)) return node;
    const tabs = node.tabs.filter((id) => id !== panelId);
    return {
      ...node,
      tabs,
      activeTab: tabs.length > 0 ? nextActiveTab : null,
    };
  });
  return normalizeDockLayout({
    version: 1,
    root: nextRoot,
    panels: nextPanels,
    activeGroupId: layout.activeGroupId,
    activePanelId:
      layout.activePanelId === panelId ? nextActiveTab : layout.activePanelId,
  });
}

export function activateDockPanel(
  layout: DockLayout,
  panelId: string,
): DockLayout {
  const group = findDockGroupByPanel(layout.root, panelId);
  if (!group) return layout;
  if (
    layout.activeGroupId === group.id &&
    layout.activePanelId === panelId &&
    group.activeTab === panelId
  ) {
    return layout;
  }
  const nextRoot = mapNode(layout.root, (node) => {
    if (node.type !== "group" || node.id !== group.id) return node;
    return { ...node, activeTab: panelId };
  });
  return {
    ...layout,
    root: nextRoot,
    activeGroupId: group.id,
    activePanelId: panelId,
  };
}

export function setGroupActiveTab(
  layout: DockLayout,
  groupId: string,
  panelId: string,
): DockLayout {
  const group = findDockGroup(layout.root, groupId);
  if (!group || !group.tabs.includes(panelId)) return layout;
  return activateDockPanel(layout, panelId);
}

export function activateDockGroup(
  layout: DockLayout,
  groupId: string,
): DockLayout {
  const group = findDockGroup(layout.root, groupId);
  if (!group || !group.activeTab) return layout;
  if (
    layout.activeGroupId === group.id &&
    layout.activePanelId === group.activeTab
  ) {
    return layout;
  }
  return {
    ...layout,
    activeGroupId: group.id,
    activePanelId: group.activeTab,
  };
}

export function setDockPanelTitle(
  layout: DockLayout,
  panelId: string,
  title: string,
): DockLayout {
  const panel = layout.panels[panelId];
  if (!panel || panel.title === title) return layout;
  return {
    ...layout,
    panels: {
      ...layout.panels,
      [panelId]: { ...panel, title },
    },
  };
}

export function moveDockPanel(
  layout: DockLayout,
  panelId: string,
  targetGroupId: string,
  zone: DockDropZone,
  index?: number,
): DockLayout {
  const panel = layout.panels[panelId];
  const sourceGroup = findDockGroupByPanel(layout.root, panelId);
  const targetGroup =
    findDockGroup(layout.root, targetGroupId) ??
    findDockEmpty(layout.root, targetGroupId);
  if (!panel || !sourceGroup || !targetGroup) return layout;
  if (
    targetGroup.type === "group" &&
    sourceGroup.id === targetGroup.id &&
    zone !== "center" &&
    sourceGroup.tabs.length <= 1
  ) {
    return layout;
  }
  layout = keepDockPanel(layout, panelId);
  if (
    targetGroup.type === "group" &&
    sourceGroup.id === targetGroup.id &&
    zone === "center"
  ) {
    const currentIndex = sourceGroup.tabs.indexOf(panelId);
    const tabs = sourceGroup.tabs.filter((id) => id !== panelId);
    const insertAt =
      index === undefined
        ? tabs.length
        : Math.max(0, Math.min(index, tabs.length));
    if (insertAt === currentIndex && sourceGroup.activeTab === panelId) {
      return layout;
    }
    tabs.splice(insertAt, 0, panelId);
    const nextRoot = mapNode(layout.root, (node) =>
      node.type === "group" && node.id === sourceGroup.id
        ? { ...node, tabs, activeTab: panelId }
        : node,
    );
    return {
      ...layout,
      root: nextRoot,
      activeGroupId: sourceGroup.id,
      activePanelId: panelId,
    };
  }

  const strippedRoot = mapNode(layout.root, (node) => {
    if (node.type !== "group" || node.id !== sourceGroup.id) return node;
    const tabs = node.tabs.filter((id) => id !== panelId);
    const activeTab =
      node.activeTab === panelId ? (tabs[0] ?? null) : node.activeTab;
    return { ...node, tabs, activeTab };
  });
  const inserted = insertIntoGroup(
    strippedRoot,
    targetGroupId,
    panelId,
    zone,
    index,
  );
  return normalizeDockLayout({
    version: 1,
    root: inserted.root,
    panels: layout.panels,
    activeGroupId: inserted.groupId,
    activePanelId: panelId,
  });
}

export function splitDockPanel(
  layout: DockLayout,
  panelId: string,
  direction: DockSplitDirection,
): DockLayout {
  const group = findDockGroupByPanel(layout.root, panelId);
  if (!group || group.tabs.length <= 1) return layout;
  return moveDockPanel(layout, panelId, group.id, direction);
}

export function resizeDockSplit(
  layout: DockLayout,
  splitId: string,
  sizes: number[],
): DockLayout {
  let changed = false;
  const nextRoot = mapNode(layout.root, (node) => {
    if (node.type !== "split" || node.id !== splitId) return node;
    const nextSizes = normalizeSizes(sizes, node.children.length);
    if (
      nextSizes.length === node.sizes.length &&
      nextSizes.every(
        (size, index) => Math.abs(size - node.sizes[index]!) < 0.01,
      )
    ) {
      return node;
    }
    changed = true;
    return { ...node, sizes: nextSizes };
  });
  return changed ? { ...layout, root: nextRoot } : layout;
}

/** The drop target that stands for the whole dock while it has no groups. */
export const emptyDockTarget = "dock-empty";

function hitTestDropZone(
  rect: DOMRect,
  x: number,
  y: number,
  hasTabBar = true,
): DockDropZone {
  if (rect.width <= 0 || rect.height <= 0) return "center";
  const relX = (x - rect.left) / rect.width;
  const relY = (y - rect.top) / rect.height;
  // Keep the header strip (top 40px) as a tab-bar drop zone so dropping onto tabs merges into the group.
  if (hasTabBar && y - rect.top <= 40) return "center";
  const edge = 0.25;
  const distances: { zone: DockDropZone; dist: number }[] = [
    { zone: "left", dist: relX },
    { zone: "right", dist: 1 - relX },
    { zone: "top", dist: relY },
    { zone: "bottom", dist: 1 - relY },
  ];
  distances.sort((a, b) => a.dist - b.dist);
  return distances[0]!.dist < edge ? distances[0]!.zone : "center";
}

export const dock = definePrimitive({
  name: "dock",
  options: {
    layout: "value",
    defaultLayout: "value",
    onLayoutChange: "callback",
    onActivePanelChange: "callback",
  },
  controlled: ["layout"],
  state: (options: DockOptions) => ({
    layout: normalizeDockLayout(
      options.layout ?? options.defaultLayout ?? createEmptyDockLayout(),
    ),
    draggingPanelId: null as string | null,
    dropTarget: null as DockDropTarget | null,
  }),
  sync: (options) =>
    options.layout === undefined
      ? {}
      : { layout: normalizeDockLayout(options.layout) },
  api: (context) => {
    const change = createChange(context);
    let stopDrag: (() => void) | undefined;
    context.onDestroy(() => stopDrag?.());

    function commitLayout(
      next: DockLayout,
      reason: DockChangeReason,
      event?: Event,
    ) {
      const prev = context.store.get().layout;
      if (next === prev) return;
      const accepted = change("layout", next, { reason, event });
      if (accepted && prev.activePanelId !== next.activePanelId) {
        context.options().onActivePanelChange?.(next.activePanelId);
      }
    }

    function openPanel(panel: DockPanel, options?: OpenDockPanelOptions) {
      const next = addDockPanel(context.store.get().layout, panel, options);
      commitLayout(next, "open");
    }

    function togglePanel(panel: DockPanel, options?: OpenDockPanelOptions) {
      const exists = Boolean(context.store.get().layout.panels[panel.id]);
      const next = toggleDockPanel(context.store.get().layout, panel, options);
      commitLayout(next, exists ? "close" : "open");
    }

    function keepPanel(panelId: string, event?: Event) {
      const next = keepDockPanel(context.store.get().layout, panelId);
      commitLayout(next, "activate", event);
    }

    function closePanel(panelId: string, event?: Event) {
      const next = removeDockPanel(context.store.get().layout, panelId);
      commitLayout(next, "close", event);
    }

    function activatePanel(panelId: string, event?: Event) {
      const next = activateDockPanel(context.store.get().layout, panelId);
      commitLayout(next, "activate", event);
    }

    function selectGroupTab(groupId: string, panelId: string, event?: Event) {
      const next = setGroupActiveTab(
        context.store.get().layout,
        groupId,
        panelId,
      );
      commitLayout(next, "activate", event);
    }

    function activateGroup(groupId: string, event?: Event) {
      const next = activateDockGroup(context.store.get().layout, groupId);
      commitLayout(next, "activate", event);
    }

    function movePanel(
      panelId: string,
      targetGroupId: string,
      zone: DockDropZone,
      index?: number,
      event?: Event,
    ) {
      const next = moveDockPanel(
        context.store.get().layout,
        panelId,
        targetGroupId,
        zone,
        index,
      );
      commitLayout(next, "move", event);
    }

    function splitPanel(
      panelId: string,
      direction: DockSplitDirection,
      event?: Event,
    ) {
      const next = splitDockPanel(
        context.store.get().layout,
        panelId,
        direction,
      );
      commitLayout(next, "split", event);
    }

    function resizeSplit(splitId: string, sizes: number[], event?: Event) {
      const next = resizeDockSplit(context.store.get().layout, splitId, sizes);
      commitLayout(next, "resize", event);
    }

    function setPanelTitle(panelId: string, title: string) {
      const next = setDockPanelTitle(
        context.store.get().layout,
        panelId,
        title,
      );
      commitLayout(next, "rename");
    }

    function restoreLayout(layout: DockLayout) {
      commitLayout(normalizeDockLayout(layout), "restore");
    }

    function clear() {
      commitLayout(createEmptyDockLayout(), "imperative");
    }

    // Drags a panel, by its tab or from a panel source, and drops it on a group or one of its edges.
    function startDrag(
      panelId: string,
      event: PointerEvent,
      el: HTMLElement,
      drop: (target: DockDropTarget, endEvent: Event) => void,
      ignoreGroupId?: string,
    ) {
      if (event.button !== 0) return;
      stopDrag?.();
      let preview: DragPreview | undefined;
      const doc = el.ownerDocument;
      // A drag crosses editors and panels, so text under the pointer stays unselected.
      const blockSelection = (selectEvent: Event) =>
        selectEvent.preventDefault();
      const release = bindDrag(el, event, {
        threshold: dragThreshold,
        cancelOnEscape: true,
        onStart: () => {
          doc.getSelection()?.removeAllRanges();
          doc.addEventListener("selectstart", blockSelection, true);
          preview = bindDragPreview(el, { x: event.clientX, y: event.clientY });
        },
        onMove: ({ x, y }) => {
          preview?.move(x, y);
          const current = context.store.get();
          let hit: DockDropTarget | null = null;
          for (const target of listDockDropTargets(current.layout.root)) {
            if (target.id === ignoreGroupId) continue;
            const groupEl = context.element("group", target.id);
            if (!groupEl) continue;
            const rect = groupEl.getBoundingClientRect();
            if (
              x >= rect.left &&
              x <= rect.right &&
              y >= rect.top &&
              y <= rect.bottom
            ) {
              hit = {
                groupId: target.id,
                zone: hitTestDropZone(rect, x, y, target.type === "group"),
              };
              break;
            }
          }
          const rootEl = context.element("root");
          if (!hit && current.layout.root === null && rootEl) {
            const rect = rootEl.getBoundingClientRect();
            if (
              x >= rect.left &&
              x <= rect.right &&
              y >= rect.top &&
              y <= rect.bottom
            )
              hit = {
                groupId: emptyDockTarget,
                zone: hitTestDropZone(rect, x, y, false),
              };
          }
          if (
            current.draggingPanelId !== panelId ||
            current.dropTarget?.groupId !== hit?.groupId ||
            current.dropTarget?.zone !== hit?.zone
          ) {
            context.store.set({ draggingPanelId: panelId, dropTarget: hit });
          }
        },
        onEnd: (endEvent, canceled) => {
          const target = context.store.get().dropTarget;
          context.store.set({ draggingPanelId: null, dropTarget: null });
          stopDrag?.();
          if (!canceled && target) drop(target, endEvent);
        },
      });
      stopDrag = () => {
        release();
        doc.removeEventListener("selectstart", blockSelection, true);
        preview?.remove();
        stopDrag = undefined;
      };
    }

    function announceDrop(title: string, zone: DockDropZone, verb: string) {
      announce(
        zone === "center"
          ? `${verb} ${title}`
          : `Split ${title} to the ${zone}`,
      );
    }

    function startTabDrag(
      panelId: string,
      event: PointerEvent,
      el: HTMLElement,
    ) {
      if (
        event.target instanceof Element &&
        event.target.closest("[data-dock-no-drag]")
      ) {
        return;
      }
      if (!findDockGroupByPanel(context.store.get().layout.root, panelId))
        return;
      startDrag(panelId, event, el, (target, endEvent) => {
        const panel = context.store.get().layout.panels[panelId];
        movePanel(panelId, target.groupId, target.zone, undefined, endEvent);
        if (panel) announceDrop(panel.title, target.zone, "Moved");
      });
    }

    function startPanelDrag(
      panel: DockPanel,
      event: PointerEvent,
      el: HTMLElement,
    ) {
      const sourceGroupId = listDockDropTargets(
        context.store.get().layout.root,
      ).find((target) => context.element("group", target.id)?.contains(el))?.id;
      startDrag(
        panel.id,
        event,
        el,
        (target, endEvent) => {
          if (context.store.get().layout.panels[panel.id]) {
            movePanel(
              panel.id,
              target.groupId,
              target.zone,
              undefined,
              endEvent,
            );
          } else {
            openPanel(panel, {
              groupId:
                target.groupId === emptyDockTarget ? undefined : target.groupId,
              position: target.zone,
            });
          }
          announceDrop(panel.title, target.zone, "Opened");
        },
        sourceGroupId,
      );
    }

    return {
      openPanel,
      togglePanel,
      keepPanel,
      closePanel,
      activatePanel,
      selectGroupTab,
      activateGroup,
      movePanel,
      splitPanel,
      resizeSplit,
      setPanelTitle,
      restoreLayout,
      clear,
      startTabDrag,
      startPanelDrag,
      getLayout: () => context.store.get().layout,
      getPanel: (panelId: string) => context.store.get().layout.panels[panelId],
      getActivePanel: () => {
        const { layout } = context.store.get();
        return layout.activePanelId
          ? layout.panels[layout.activePanelId]
          : undefined;
      },
      getPanels: () => Object.values(context.store.get().layout.panels),
    };
  },
  slots: (slot) => ({
    root: slot({
      role: "region",
      keys: {
        none: "Tabs and resizable handles inside the dock own keyboard navigation.",
      },
      // Drag sources outside the dock reach it through the document.
      bind: (el, { api }) => {
        const doc = el.ownerDocument;
        const onDrag = (event: Event) => {
          const { detail, target } = event as CustomEvent<PanelDragDetail>;
          if (target instanceof HTMLElement)
            api.startPanelDrag(detail.panel, detail.event, target);
        };
        doc.addEventListener(panelDragEvent, onDrag);
        return () => doc.removeEventListener(panelDragEvent, onDrag);
      },
      attrs: (state) => ({
        "data-dragging": state.draggingPanelId ? "" : undefined,
        "data-empty": state.layout.root === null ? "" : undefined,
      }),
      state: (state) => ({
        dragging: state.draggingPanelId !== null,
        empty: state.layout.root === null,
      }),
    }),
    group: slot<
      { value: string },
      { active: boolean; dropZone: DockDropZone | null }
    >({
      props: { value: "string" },
      attrs: (state, part) => ({
        "data-active": state.layout.activeGroupId === part.key ? "" : undefined,
        "data-drop-zone":
          state.dropTarget?.groupId === part.key
            ? state.dropTarget.zone
            : undefined,
      }),
      state: (state, part) => ({
        active: state.layout.activeGroupId === part.key,
        dropZone:
          state.dropTarget?.groupId === part.key ? state.dropTarget.zone : null,
      }),
      on: {
        focusin: (event, { key, api }) => api.activateGroup(key, event),
        pointerdown: (event, { key, api }) => api.activateGroup(key, event),
      },
    }),
    "tab-drag": slot<{ value: string }, { dragging: boolean }>({
      props: { value: "string" },
      attrs: (state, part) => ({
        "data-dragging": state.draggingPanelId === part.key ? "" : undefined,
      }),
      state: (state, part) => ({
        dragging: state.draggingPanelId === part.key,
      }),
      on: {
        pointerdown: (event, { el, key, api }) => {
          if (el) api.startTabDrag(key, event, el);
        },
      },
    }),
    "drop-overlay": slot<{ value: string }, { zone: DockDropZone | null }>({
      props: { value: "string" },
      present: (state, part) => state.dropTarget?.groupId === part.key,
      attrs: (state, part) => ({
        "aria-hidden": "true",
        "data-zone":
          state.dropTarget?.groupId === part.key
            ? state.dropTarget.zone
            : undefined,
      }),
      state: (state, part) => ({
        zone:
          state.dropTarget?.groupId === part.key ? state.dropTarget.zone : null,
      }),
    }),
  }),
  agent: {
    actions: ["activatePanel", "closePanel", "splitPanel", "movePanel"],
    items: (api) =>
      api.getPanels().map((panel) => ({
        value: panel.id,
        label: panel.title,
      })),
    reveals: true,
  },
});
