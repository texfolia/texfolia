import {
  findDockEmpty,
  findDockGroup,
  findDockGroupByPanel,
  listDockGroups,
  mapNode,
  nextNodeId,
  normalizeDockLayout,
  normalizeSizes,
} from "./layout.ts";
import type {
  DockDropZone,
  DockEmptyNode,
  DockGroupNode,
  DockLayout,
  DockNode,
  DockOrientation,
  DockPanel,
  DockSplitDirection,
  OpenDockPanelOptions,
} from "./types.ts";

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
  if (!group) return layout;
  if (group.tabs.length > 1)
    return moveDockPanel(layout, panelId, group.id, direction);

  const before = direction === "left" || direction === "top";
  const empty: DockEmptyNode = {
    type: "empty",
    id: nextNodeId(layout.root, "e"),
  };
  const split: DockNode = {
    type: "split",
    id: nextNodeId(layout.root, "s"),
    orientation:
      direction === "left" || direction === "right" ? "horizontal" : "vertical",
    children: before ? [empty, group] : [group, empty],
    sizes: [50, 50],
  };
  const root = mapNode(layout.root, (node) =>
    node.id === group.id ? split : node,
  );
  return normalizeDockLayout({ ...layout, root });
}

export function closeDockEmptyPane(layout: DockLayout, id: string): DockLayout {
  if (!findDockEmpty(layout.root, id)) return layout;
  const root = mapNode(layout.root, (node) => {
    if (node.type !== "split") return node;
    const index = node.children.findIndex(
      (child) => child.type === "empty" && child.id === id,
    );
    if (index === -1) return node;
    return {
      ...node,
      children: node.children.filter((_, i) => i !== index),
      sizes: node.sizes.filter((_, i) => i !== index),
    };
  });
  return normalizeDockLayout({ ...layout, root });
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
