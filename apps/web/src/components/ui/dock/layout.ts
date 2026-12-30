import type {
  DockEmptyNode,
  DockGroupNode,
  DockLayout,
  DockNode,
  DockPanel,
  DockSplitNode,
} from "./types.ts";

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

export function nextNodeId(
  root: DockNode | null,
  prefix: "g" | "s" | "e",
): string {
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

export function listDockDropTargets(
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

export function normalizeSizes(sizes: number[], count: number): number[] {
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

export function mapNode(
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
