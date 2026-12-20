import { expect, test } from "bun:test";

import {
  checkServer,
  partAttrs,
  partPresent,
  partState,
} from "@ui-sdk/core/testing";

import {
  activateDockPanel,
  addDockPanel,
  closeDockEmptyPane,
  createEmptyDockLayout,
  dock,
  type DockChangeReason,
  type DockLayout,
  findDockGroupByPanel,
  keepDockPanel,
  listDockGroups,
  moveDockPanel,
  normalizeDockLayout,
  previewDockPanel,
  removeDockPanel,
  resizeDockSplit,
  setDockPanelTitle,
  splitDockPanel,
  toggleDockPanel,
} from "./index";

declare global {
  var __UI_SDK_STRICT__: boolean | undefined;
}
globalThis.__UI_SDK_STRICT__ = true;

test("splitting a single tab keeps it open and creates a closable empty pane", () => {
  const layout = addDockPanel(createEmptyDockLayout(), {
    id: "main",
    component: "source",
    title: "main.tex",
  });
  const next = splitDockPanel(layout, "main", "right");
  const root = next.root;

  if (root?.type !== "split") throw new Error("Expected a split");
  const [existing, empty] = root.children;
  if (!empty || empty.type !== "empty")
    throw new Error("Expected an empty pane");

  expect(root.orientation).toBe("horizontal");
  expect(existing).toEqual(layout.root ?? undefined);
  expect(next.activePanelId).toBe("main");
  expect(closeDockEmptyPane(next, empty.id)).toEqual(layout);
});

test("dock layout tree opens, activates, renames, splits, resizes, moves, and collapses empty groups", () => {
  let layout = createEmptyDockLayout();
  layout = addDockPanel(layout, {
    id: "main",
    component: "editor",
    title: "main.tex",
  });
  layout = addDockPanel(layout, {
    id: "refs",
    component: "editor",
    title: "refs.bib",
  });

  expect(layout.activePanelId).toBe("refs");
  expect(listDockGroups(layout.root)).toHaveLength(1);
  expect(findDockGroupByPanel(layout.root, "main")?.tabs).toEqual([
    "main",
    "refs",
  ]);

  layout = activateDockPanel(layout, "main");

  expect(layout.activePanelId).toBe("main");

  layout = setDockPanelTitle(layout, "main", "paper.tex");

  expect(layout.panels.main?.title).toBe("paper.tex");

  layout = splitDockPanel(layout, "refs", "right");

  expect(layout.root?.type).toBe("split");
  expect(listDockGroups(layout.root)).toHaveLength(2);
  expect(layout.activePanelId).toBe("refs");

  if (layout.root?.type === "split") {
    layout = resizeDockSplit(layout, layout.root.id, [30, 70]);

    expect(
      layout.root?.type === "split" ? layout.root.sizes.map(Math.round) : [],
    ).toEqual([30, 70]);
  }

  const mainGroup = findDockGroupByPanel(layout.root, "main")!;
  layout = moveDockPanel(layout, "refs", mainGroup.id, "center", 0);

  expect(layout.root?.type).toBe("group");
  expect(findDockGroupByPanel(layout.root, "refs")?.tabs).toEqual([
    "refs",
    "main",
  ]);

  layout = removeDockPanel(layout, "refs");

  expect(layout.panels.refs).toBeUndefined();
  expect(layout.activePanelId).toBe("main");

  layout = removeDockPanel(layout, "main");

  expect(layout.root).toBeNull();
  expect(layout.activePanelId).toBeNull();
  expect(layout.activeGroupId).toBeNull();
});

test("normalizeDockLayout flattens same-orientation splits and drops orphaned tabs", () => {
  const layout = normalizeDockLayout({
    version: 1,
    root: {
      type: "split",
      id: "s-1",
      orientation: "horizontal",
      sizes: [50, 50],
      children: [
        {
          type: "group",
          id: "g-1",
          tabs: ["a", "missing"],
          activeTab: "missing",
        },
        {
          type: "split",
          id: "s-2",
          orientation: "horizontal",
          sizes: [50, 50],
          children: [
            { type: "group", id: "g-2", tabs: ["b"], activeTab: "b" },
            { type: "group", id: "g-3", tabs: ["c"], activeTab: "c" },
          ],
        },
      ],
    },
    panels: {
      a: { id: "a", component: "editor", title: "a.tex" },
      b: { id: "b", component: "editor", title: "b.tex" },
      c: { id: "c", component: "editor", title: "c.tex" },
      orphan: { id: "orphan", component: "editor", title: "orphan.tex" },
    },
    activeGroupId: "g-1",
    activePanelId: "missing",
  });

  expect(layout.panels.orphan).toBeUndefined();
  expect(layout.root?.type).toBe("split");

  if (layout.root?.type === "split") {
    expect(layout.root.children).toHaveLength(3);
    expect(layout.root.sizes.map(Math.round)).toEqual([50, 25, 25]);
  }

  expect(layout.activePanelId).toBe("a");
});

test("dock primitive tracks changes, reasons, cancellation, and controlled sync", () => {
  const events: { reason: DockChangeReason; active: string | null }[] = [];
  const activeChanges: (string | null)[] = [];
  let rejectClose = true;

  const instance = dock({
    id: "test-dock",
    onLayoutChange: (next, details) => {
      if (details.reason === "close" && rejectClose) {
        details.cancel();
        return;
      }
      events.push({ reason: details.reason, active: next.activePanelId });
    },
    onActivePanelChange: (panelId) => activeChanges.push(panelId),
  });

  try {
    instance.api.openPanel({
      id: "p1",
      component: "editor",
      title: "main.tex",
    });
    instance.api.openPanel({
      id: "p2",
      component: "editor",
      title: "notes.md",
    });

    expect(instance.api.getActivePanel()?.id).toBe("p2");
    expect(events.map((entry) => entry.reason)).toEqual(["open", "open"]);
    expect(activeChanges).toEqual(["p1", "p2"]);

    instance.api.closePanel("p2");

    expect(instance.api.getPanel("p2")).toBeDefined();

    rejectClose = false;
    instance.api.closePanel("p2");

    expect(instance.api.getPanel("p2")).toBeUndefined();
    expect(instance.api.getActivePanel()?.id).toBe("p1");
    expect(events.at(-1)).toEqual({ reason: "close", active: "p1" });

    instance.api.openPanel({
      id: "p3",
      component: "editor",
      title: "appendix.tex",
    });
    instance.api.splitPanel("p3", "right");

    expect(events.at(-1)?.reason).toBe("split");
    expect(listDockGroups(instance.api.getLayout().root)).toHaveLength(2);
  } finally {
    instance.destroy();
  }
});

test("dock primitive renders safely on the server and exposes slot attributes and state", () => {
  let layout: DockLayout = createEmptyDockLayout();
  layout = addDockPanel(layout, {
    id: "main",
    component: "editor",
    title: "main.tex",
  });
  const groupId = listDockGroups(layout.root)[0]!.id;

  const html = checkServer(
    dock,
    { defaultLayout: layout },
    `<root aria-label="Workspace"><group value="${groupId}"><tab-drag value="main">main.tex</tab-drag><drop-overlay value="${groupId}"></drop-overlay></group></root>`,
  );

  expect(html).toContain('role="region"');
  expect(html).toContain('data-slot="dock-group"');
  expect(html).toContain("data-active");

  const instance = dock({ id: "test-dock-ssr", defaultLayout: layout });
  try {
    const rootPart = instance.part("root", {});

    expect(partAttrs(rootPart)).toMatchObject({ role: "region" });
    expect(partState(rootPart)).toEqual({ dragging: false, empty: false });

    const groupPart = instance.part("group", { value: groupId });

    expect(partAttrs(groupPart)).toMatchObject({ "data-active": "" });
    expect(partState(groupPart)).toEqual({ active: true, dropZone: null });

    const tabDragPart = instance.part("tab-drag", { value: "main" });

    expect(partState(tabDragPart)).toEqual({ dragging: false });

    const overlayPart = instance.part("drop-overlay", { value: groupId });

    expect(partPresent(overlayPart)).toBe(false);

    instance.api.clear();

    expect(partState(instance.part("root", {}))).toEqual({
      dragging: false,
      empty: true,
    });
    expect(partAttrs(instance.part("root", {}))).toMatchObject({
      "data-empty": "",
    });
  } finally {
    instance.destroy();
  }
});

const sourcePanel = (id: string) => ({ id, title: id, component: "editor" });

test("an editor group reuses its preview slot and keeps edited or explicitly opened tabs", () => {
  let layout = previewDockPanel(
    createEmptyDockLayout(),
    sourcePanel("main.tex"),
  );
  layout = previewDockPanel(layout, sourcePanel("texfolia.toml"));

  expect(Object.keys(layout.panels)).toEqual(["texfolia.toml"]);
  expect(layout.panels["texfolia.toml"]?.preview).toBe(true);

  layout = keepDockPanel(layout, "texfolia.toml");
  layout = previewDockPanel(layout, sourcePanel("other.tex"));
  layout = previewDockPanel(layout, sourcePanel("texfolia.toml"));

  expect(layout.activePanelId).toBe("texfolia.toml");
  expect(layout.panels["texfolia.toml"]?.preview).toBe(false);

  layout = previewDockPanel(layout, sourcePanel("main.tex"));

  expect(listDockGroups(layout.root)[0]?.tabs).toEqual([
    "texfolia.toml",
    "main.tex",
  ]);
});

test("preview replacement stays in the focused split and preserves its size", () => {
  let layout = addDockPanel(createEmptyDockLayout(), sourcePanel("left"));
  layout = previewDockPanel(layout, sourcePanel("right"));
  layout = splitDockPanel(layout, "right", "right");
  layout = previewDockPanel(layout, sourcePanel("old"));
  layout = activateDockPanel(layout, "left");
  layout = previewDockPanel(layout, sourcePanel("next"));
  layout = previewDockPanel(layout, sourcePanel("new"));

  expect(listDockGroups(layout.root).map((group) => group.tabs)).toEqual([
    ["left", "new"],
    ["right", "old"],
  ]);
  expect(layout.panels.right?.preview).toBe(false);
  expect(layout.activePanelId).toBe("new");
});

test("weighted split sizes and togglePanel open and close tool panels through the primitive api", () => {
  const instance = dock({
    id: "dock-tools",
    defaultLayout: previewDockPanel(
      createEmptyDockLayout(),
      sourcePanel("main.tex"),
    ),
  });
  try {
    instance.api.keepPanel("main.tex");

    expect(instance.get().layout.panels["main.tex"]?.preview).toBe(false);

    const settings = {
      id: "settings",
      title: "Settings",
      component: "settings",
    };
    instance.api.togglePanel(settings, { position: "right", size: 42 });

    const opened = instance.get().layout;

    expect(opened.root?.type).toBe("split");

    if (opened.root?.type === "split") {
      expect(opened.root.sizes[0]).toBeCloseTo(58);
      expect(opened.root.sizes[1]).toBeCloseTo(42);
    }

    expect(opened.panels.settings?.title).toBe("Settings");

    instance.api.togglePanel(settings, { position: "right", size: 42 });

    expect(instance.get().layout.panels.settings).toBeUndefined();
    expect(
      toggleDockPanel(opened, settings, { position: "right", size: 42 }).panels
        .settings,
    ).toBeUndefined();
  } finally {
    instance.destroy();
  }
});

test("inserting a non-full-size panel into an empty dock keeps an empty slot and aligns with drops", () => {
  const projectPanel = {
    id: "project",
    title: "Project",
    component: "project",
  };
  let layout = addDockPanel(createEmptyDockLayout(), projectPanel, {
    position: "right",
    size: 24,
  });

  expect(layout.root?.type).toBe("split");

  if (layout.root?.type === "split") {
    expect(layout.root.orientation).toBe("horizontal");
    expect(layout.root.children.map((c) => c.type)).toEqual(["empty", "group"]);
    expect(layout.root.sizes[0]).toBeCloseTo(76);
    expect(layout.root.sizes[1]).toBeCloseTo(24);
  }

  // Opening a file replaces the empty slot in place, keeping Project docked at 24%.
  layout = previewDockPanel(layout, sourcePanel("main.tex"));

  expect(layout.root?.type).toBe("split");

  if (layout.root?.type === "split") {
    expect(layout.root.children.map((c) => c.type)).toEqual(["group", "group"]);
    expect(layout.root.sizes[0]).toBeCloseTo(76);
    expect(layout.root.sizes[1]).toBeCloseTo(24);
  }

  // Edge drop on an empty dock (50% preview) creates a 50/50 split with an empty slot.
  let edgeDrop = addDockPanel(
    createEmptyDockLayout(),
    sourcePanel("left.tex"),
    {
      position: "left",
    },
  );

  expect(edgeDrop.root?.type).toBe("split");

  if (edgeDrop.root?.type === "split") {
    expect(edgeDrop.root.children.map((c) => c.type)).toEqual([
      "group",
      "empty",
    ]);
    expect(edgeDrop.root.sizes).toEqual([50, 50]);
  }

  // Closing the only real panel collapses the remaining empty slot back to an empty dock.
  edgeDrop = removeDockPanel(edgeDrop, "left.tex");

  expect(edgeDrop.root).toBeNull();
});

test("previewDockPanel targets an explicit groupId even when another group is active", () => {
  let layout = previewDockPanel(
    createEmptyDockLayout(),
    sourcePanel("main.tex"),
  );
  layout = addDockPanel(
    layout,
    { id: "project", title: "Project", component: "project" },
    { position: "right", size: 24 },
  );
  const [editorGroup, toolGroup] = listDockGroups(layout.root);

  expect(layout.activeGroupId).toBe(toolGroup?.id ?? null);

  layout = previewDockPanel(
    layout,
    { id: "out:main.pdf", title: "main.pdf", component: "generated" },
    { groupId: editorGroup?.id },
  );

  expect(listDockGroups(layout.root).map((group) => group.tabs)).toEqual([
    ["out:main.pdf"],
    ["project"],
  ]);
  expect(layout.activePanelId).toBe("out:main.pdf");
});
