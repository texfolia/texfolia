import { describe, expect, test } from "bun:test";

import {
  createEmptyDockLayout,
  listDockGroups,
} from "../components/ui/dock/layout.ts";
import {
  activateDockPanel,
  addDockPanel,
  resizeDockSplit,
  splitDockPanel,
} from "../components/ui/dock/operations.ts";
import type { DockLayout } from "../components/ui/dock/types.ts";
import {
  createDockLayoutPersistence,
  type DockLayoutStorage,
  projectDockLayoutKey,
  projectDockLayoutPrefix,
  restoreWorkspaceLayout,
} from "./dock-layout-storage.ts";
import {
  defaultProjectDockLayout,
  type DockProjectFile,
  encodeDockLayout,
  filePanel,
  outputPanel,
  previewPanel,
  restoreDockLayout,
  toolPanel,
} from "./dock-layout.ts";
import {
  defaultBottom,
  defaultSidebars,
  moveTool,
  reconcileSidebars,
} from "./sidebar-layout.ts";

function workspace(layout: DockLayout) {
  return {
    bottom: defaultBottom,
    layout,
    sidebars: reconcileSidebars(defaultSidebars(), layout),
  };
}

function memoryStorage() {
  const data = new Map<string, string>();
  const writes: { key: string; value: string }[] = [];
  const storage: DockLayoutStorage = {
    getItem(key) {
      return data.get(key) ?? null;
    },
    setItem(key, value) {
      writes.push({ key, value });
      data.set(key, value);
    },
  };
  return { storage, writes };
}

const mainFile: DockProjectFile = {
  id: "file-main",
  path: "main.tex",
  kind: "text",
};
const notesFile: DockProjectFile = {
  id: "file-notes",
  path: "notes.md",
  kind: "text",
};
const refsFile: DockProjectFile = {
  id: "file-refs",
  path: "refs.bib",
  kind: "text",
};

const projectFiles = [mainFile, notesFile, refsFile];
const filesById = new Map(projectFiles.map((file) => [file.id, file]));

describe("dock layout persistence", () => {
  test("two different layouts survive reload with groups, tabs, split sizes, and active selection intact", () => {
    const { storage } = memoryStorage();
    const fallback = () =>
      workspace(defaultProjectDockLayout(projectFiles, mainFile.id));
    const context = {
      filesById,
      outputPaths: new Set(["main.pdf"]),
    };

    // Layout A: source + PDF preview side by side with custom 35/65 split.
    let layoutA = addDockPanel(createEmptyDockLayout(), filePanel(mainFile));
    layoutA = addDockPanel(layoutA, filePanel(refsFile));
    layoutA = addDockPanel(layoutA, outputPanel("main.pdf"), {
      position: "right",
      size: 65,
    });
    if (layoutA.root?.type === "split") {
      layoutA = resizeDockSplit(layoutA, layoutA.root.id, [35, 65]);
    }
    layoutA = activateDockPanel(layoutA, mainFile.id);

    const sessionA1 = createDockLayoutPersistence({
      userId: "user-1",
      projectId: "proj-a",
      storage,
      delayMs: 10,
    });
    sessionA1.restore(context, fallback);
    sessionA1.scheduleSave(workspace(layoutA));
    sessionA1.flush();

    const sessionA2 = createDockLayoutPersistence({
      userId: "user-1",
      projectId: "proj-a",
      storage,
      delayMs: 10,
    });
    const { layout: restoredA } = sessionA2.restore(context, fallback);

    expect(restoredA.activePanelId).toBe(mainFile.id);
    expect(listDockGroups(restoredA.root).map((group) => group.tabs)).toEqual([
      [mainFile.id, refsFile.id],
      ["out:main.pdf"],
    ]);
    expect(restoredA.root?.type).toBe("split");

    if (restoredA.root?.type === "split") {
      expect(restoredA.root.sizes.map(Math.round)).toEqual([35, 65]);
    }

    // Layout B: agent on left, notes + markdown preview split on right.
    let layoutB = addDockPanel(createEmptyDockLayout(), toolPanel("agent"));
    layoutB = addDockPanel(layoutB, filePanel(notesFile), {
      position: "right",
      size: 70,
    });
    layoutB = addDockPanel(layoutB, previewPanel(notesFile));
    layoutB = splitDockPanel(layoutB, `preview:${notesFile.id}`, "bottom");

    const sessionB1 = createDockLayoutPersistence({
      userId: "user-1",
      projectId: "proj-b",
      storage,
      delayMs: 10,
    });
    sessionB1.restore(context, fallback);
    sessionB1.scheduleSave(workspace(layoutB));
    sessionB1.flush();

    const sessionB2 = createDockLayoutPersistence({
      userId: "user-1",
      projectId: "proj-b",
      storage,
      delayMs: 10,
    });
    const { layout: restoredB } = sessionB2.restore(context, fallback);

    expect(restoredB.activePanelId).toBe(`preview:${notesFile.id}`);
    expect(listDockGroups(restoredB.root).map((group) => group.tabs)).toEqual([
      ["agent"],
      [notesFile.id],
      [`preview:${notesFile.id}`],
    ]);
    expect(restoredB.panels[`preview:${notesFile.id}`]?.title).toBe(
      "Preview notes.md",
    );
  });

  test("isolates layouts by account and project and uses the sign-out cache prefix", () => {
    const { storage } = memoryStorage();
    const fallback = () =>
      workspace(defaultProjectDockLayout(projectFiles, mainFile.id));
    const context = { filesById };

    expect(projectDockLayoutKey("user-1", "proj-1")).toBe(
      "texfolia:dock:user-1:proj-1",
    );
    expect(
      projectDockLayoutKey("user-1", "proj-1").startsWith(
        projectDockLayoutPrefix("user-1"),
      ),
    ).toBe(true);

    const custom = addDockPanel(createEmptyDockLayout(), toolPanel("agent"));

    const user1Proj1 = createDockLayoutPersistence({
      userId: "user-1",
      projectId: "proj-1",
      storage,
    });
    user1Proj1.restore(context, fallback);
    user1Proj1.scheduleSave(workspace(custom));
    user1Proj1.flush();

    // Another account on the same project gets the default layout.
    const user2Proj1 = createDockLayoutPersistence({
      userId: "user-2",
      projectId: "proj-1",
      storage,
    });
    const restoredOtherUser = user2Proj1.restore(context, fallback);

    expect(Object.keys(restoredOtherUser.layout.panels)).toEqual([mainFile.id]);
    expect(restoredOtherUser.sidebars.left.active).toBe("project");

    // The same account on another project gets the default layout.
    const user1Proj2 = createDockLayoutPersistence({
      userId: "user-1",
      projectId: "proj-2",
      storage,
    });
    const restoredOtherProject = user1Proj2.restore(context, fallback);

    expect(Object.keys(restoredOtherProject.layout.panels)).toEqual([
      mainFile.id,
    ]);
    expect(restoredOtherProject.sidebars.left.active).toBe("project");
  });

  test("never serializes document content, panel params, or file titles", () => {
    const layout: DockLayout = addDockPanel(createEmptyDockLayout(), {
      id: mainFile.id,
      component: "editor",
      title: "secret-title.tex",
      params: {
        content: "\\documentclass{article} TOP SECRET DRAFT",
        node: { id: mainFile.id, name: "secret-title.tex", kind: "text" },
      },
    });

    const raw = JSON.stringify(encodeDockLayout(layout));

    expect(raw).not.toContain("TOP SECRET DRAFT");
    expect(raw).not.toContain("secret-title.tex");
    expect(raw).not.toContain("params");
    expect(raw).not.toContain("title");
  });

  test("ignores deleted files, stale outputs, unauthorized panels, and unknown components", () => {
    let layout = addDockPanel(createEmptyDockLayout(), filePanel(mainFile));
    layout = addDockPanel(layout, filePanel(refsFile));
    layout = addDockPanel(layout, outputPanel("stale.pdf"), {
      position: "right",
    });
    layout = addDockPanel(layout, toolPanel("agent"), { position: "left" });
    layout = addDockPanel(layout, toolPanel("settings"), { position: "right" });

    const raw = encodeDockLayout(layout);
    // Rename main.tex -> paper.tex and delete refs.bib; disallow settings; remove stale.pdf.
    const renamedMain: DockProjectFile = {
      id: mainFile.id,
      path: "paper.tex",
      kind: "text",
    };
    const restored = restoreDockLayout(raw, {
      filesById: new Map([[renamedMain.id, renamedMain]]),
      outputPaths: new Set(),
      isToolPanelAllowed: (id) => id !== "settings",
    });

    expect(restored).not.toBeNull();
    expect(Object.keys(restored!.panels).sort()).toEqual([
      "agent",
      mainFile.id,
    ]);
    expect(restored!.panels[mainFile.id]?.title).toBe("paper.tex");
    expect(restored!.panels[refsFile.id]).toBeUndefined();
    expect(restored!.panels["out:stale.pdf"]).toBeUndefined();
    expect(restored!.panels.settings).toBeUndefined();
  });

  test("falls back to default when all saved panels are stale, data is invalid, or storage throws", () => {
    const fallback = () =>
      workspace(defaultProjectDockLayout(projectFiles, mainFile.id));
    const context = { filesById };

    // 1. All panels deleted -> fallback.
    const staleOnly = encodeDockLayout(
      addDockPanel(createEmptyDockLayout(), {
        id: "deleted-file",
        component: "editor",
        title: "gone.tex",
      }),
    );

    expect(
      restoreWorkspaceLayout(JSON.stringify(staleOnly), context),
    ).toBeNull();

    // 2. Malformed JSON, wrong version, prototype keys, invalid nodes -> fallback.
    expect(restoreWorkspaceLayout("{not json", context)).toBeNull();
    expect(
      restoreWorkspaceLayout(
        JSON.stringify({ version: 2, root: null, panels: {} }),
        context,
      ),
    ).toBeNull();
    expect(
      restoreWorkspaceLayout(
        JSON.stringify({
          version: 1,
          root: {
            type: "group",
            id: "g-1",
            tabs: ["constructor"],
            activeTab: "constructor",
          },
          panels: {
            constructor: { id: "constructor", component: "constructor" },
          },
          activeGroupId: "g-1",
          activePanelId: "constructor",
        }),
        context,
      ),
    ).toBeNull();

    // 3. Unavailable/throwing storage -> fallback without throwing.
    const brokenStorage: DockLayoutStorage = {
      getItem() {
        throw new Error("SecurityError");
      },
      setItem() {
        throw new Error("QuotaExceededError");
      },
    };
    const persistence = createDockLayoutPersistence({
      userId: "user-1",
      projectId: "proj-1",
      storage: brokenStorage,
    });
    const restored = persistence.restore(context, fallback);

    expect(Object.keys(restored.layout.panels)).toEqual([mainFile.id]);
    expect(restored.sidebars.left.active).toBe("project");
    expect(() => {
      persistence.scheduleSave(
        workspace(addDockPanel(createEmptyDockLayout(), toolPanel("agent"))),
      );
      persistence.flush();
    }).not.toThrow();
  });

  test("debounces rapid resize updates and flushes on dispose", async () => {
    const { storage, writes } = memoryStorage();
    const fallback = () =>
      workspace(defaultProjectDockLayout(projectFiles, mainFile.id));
    const context = { filesById };

    const persistence = createDockLayoutPersistence({
      userId: "user-1",
      projectId: "proj-1",
      storage,
      delayMs: 30,
    });
    const { layout: initial } = persistence.restore(context, () =>
      workspace(
        addDockPanel(fallback().layout, filePanel(notesFile), {
          position: "right",
        }),
      ),
    );

    expect(initial.root?.type).toBe("split");

    const splitId = initial.root?.type === "split" ? initial.root.id : "";

    // Simulate 10 drag frames synchronously.
    let current = initial;
    for (let i = 1; i <= 10; i += 1) {
      current = resizeDockSplit(current, splitId, [50 + i, 50 - i]);
      persistence.scheduleSave(workspace(current));
    }

    // No synchronous write during drag frames.
    expect(writes).toHaveLength(0);

    // Wait for debounce window.
    await new Promise((resolve) => setTimeout(resolve, 60));

    expect(writes).toHaveLength(1);

    // Scheduling the exact same layout again does not write.
    persistence.scheduleSave(workspace(current));
    await new Promise((resolve) => setTimeout(resolve, 60));

    expect(writes).toHaveLength(1);

    // A pending write is flushed synchronously on dispose.
    const finalLayout = resizeDockSplit(current, splitId, [40, 60]);
    persistence.scheduleSave(workspace(finalLayout));

    expect(writes).toHaveLength(1);

    persistence.dispose();

    expect(writes).toHaveLength(2);
  });

  test("panel launcher opens or focuses an existing background tab without closing or duplicating", () => {
    let layout = addDockPanel(
      defaultProjectDockLayout(projectFiles, mainFile.id),
      toolPanel("project"),
      { position: "right" },
    );
    // Open search in the same right group as project, pushing project to a background tab.
    layout = addDockPanel(layout, toolPanel("search"), {
      groupId: listDockGroups(layout.root).find((g) =>
        g.tabs.includes("project"),
      )?.id,
    });
    expect(layout.activePanelId).toBe("search");

    // Focusing mainFile puts both search and project in an inactive group.
    layout = activateDockPanel(layout, mainFile.id);
    expect(layout.activePanelId).toBe(mainFile.id);

    // Clicking the Files ("project") launcher focuses the background tab without duplicating.
    const focused = addDockPanel(layout, toolPanel("project"), {
      position: "right",
    });
    expect(focused.activePanelId).toBe("project");
    expect(
      listDockGroups(focused.root)
        .flatMap((g) => g.tabs)
        .filter((id) => id === "project"),
    ).toHaveLength(1);

    // Clicking the Files launcher again keeps it open and active (never closes or duplicates).
    const repeated = addDockPanel(focused, toolPanel("project"), {
      position: "right",
    });
    expect(repeated.activePanelId).toBe("project");
    expect(
      listDockGroups(repeated.root)
        .flatMap((g) => g.tabs)
        .filter((id) => id === "project"),
    ).toHaveLength(1);
  });
});

test("a moved tool has one home, even when the center is empty on reload", () => {
  const { storage } = memoryStorage();
  const options = { userId: "user", projectId: "paper", storage };
  const session = createDockLayoutPersistence(options);
  const fallback = () => workspace(createEmptyDockLayout());
  const initial = session.restore({ filesById }, fallback);
  const centered = moveTool(initial, "search", "center");
  expect(centered.layout.panels.search?.title).toBe("Search");
  expect(centered.sidebars.left.panels).not.toContain("search");
  const moved = moveTool(centered, "search", "right", 1);
  expect(moved.layout.root).toBeNull();
  expect(moved.sidebars.right.panels).toEqual(["chats", "search", "agent"]);
  expect(moved.sidebars.right.active).toBe("search");
  moved.sidebars.right.collapsed = true;
  moved.sidebars.right.size = 32;
  session.scheduleSave(moved);
  session.dispose();
  expect(
    createDockLayoutPersistence(options).restore({ filesById }, fallback),
  ).toEqual(moved);
});

test("legacy project panes migrate without discarding an open tool or file", () => {
  let dock = addDockPanel(createEmptyDockLayout(), filePanel(mainFile));
  dock = addDockPanel(dock, toolPanel("project"), { position: "right" });
  dock = addDockPanel(dock, toolPanel("review"));
  const saved = restoreWorkspaceLayout(JSON.stringify(encodeDockLayout(dock)), {
    filesById,
  })!;
  expect(listDockGroups(saved.layout.root).map((group) => group.tabs)).toEqual([
    [mainFile.id],
    ["review"],
  ]);
  expect(saved.sidebars.left.active).toBe("project");
  expect(saved.sidebars.left.panels).not.toContain("review");
});

test("invalid sidebar entries cannot duplicate tools or take documents out of the center", () => {
  const dock = encodeDockLayout(
    defaultProjectDockLayout(projectFiles, mainFile.id),
  );
  const sidebars = {
    left: {
      panels: ["project", "project", "settings", mainFile.id, "unknown"],
      active: "settings",
      size: -5,
    },
    right: {
      panels: ["project", "agent", "review"],
      active: "project",
      size: 200,
    },
  };
  const restored = restoreWorkspaceLayout(
    JSON.stringify({ version: 2, dock, sidebars }),
    { filesById, isToolPanelAllowed: (id) => id !== "review" },
  )!;
  expect(restored.sidebars.left.panels).toEqual(["project"]);
  expect(restored.sidebars.right.panels).toEqual(["agent"]);
  expect(restored.sidebars.right.active).toBe("agent");
  expect(restored.sidebars.left.size).toBeGreaterThan(0);
  expect(restored.sidebars.right.size).toBeLessThan(50);
  expect(restored.layout.activePanelId).toBe(mainFile.id);
});

test("a stale last file does not reset a customized sidebar", () => {
  const dock = encodeDockLayout(
    defaultProjectDockLayout(projectFiles, mainFile.id),
  );
  const sidebars = defaultSidebars();
  sidebars.left.size = 31;
  sidebars.left.active = "git";
  const restored = restoreWorkspaceLayout(
    JSON.stringify({ version: 2, dock, sidebars }),
    { filesById: new Map() },
  );
  expect(restored?.layout.root).toBeNull();
  expect(restored?.sidebars).toEqual(sidebars);
});
