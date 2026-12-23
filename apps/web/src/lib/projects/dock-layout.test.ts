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
} from "./dock-layout-storage.ts";
import {
  defaultProjectDockLayout,
  type DockProjectFile,
  filePanel,
  outputPanel,
  previewPanel,
  restoreDockLayout,
  serializeDockLayout,
  toolPanel,
} from "./dock-layout.ts";

function memoryStorage() {
  const data = new Map<string, string>();
  const writes: { key: string; value: string }[] = [];
  const removals: string[] = [];
  const storage: DockLayoutStorage = {
    getItem(key) {
      return data.get(key) ?? null;
    },
    setItem(key, value) {
      writes.push({ key, value });
      data.set(key, value);
    },
    removeItem(key) {
      removals.push(key);
      data.delete(key);
    },
  };
  return { storage, data, writes, removals };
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
    const fallback = () => defaultProjectDockLayout(projectFiles, mainFile.id);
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
    sessionA1.scheduleSave(layoutA);
    sessionA1.flush();

    const sessionA2 = createDockLayoutPersistence({
      userId: "user-1",
      projectId: "proj-a",
      storage,
      delayMs: 10,
    });
    const restoredA = sessionA2.restore(context, fallback);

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
    sessionB1.scheduleSave(layoutB);
    sessionB1.flush();

    const sessionB2 = createDockLayoutPersistence({
      userId: "user-1",
      projectId: "proj-b",
      storage,
      delayMs: 10,
    });
    const restoredB = sessionB2.restore(context, fallback);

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
    const fallback = () => defaultProjectDockLayout(projectFiles, mainFile.id);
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
    user1Proj1.scheduleSave(custom);
    user1Proj1.flush();

    // Another account on the same project gets the default layout.
    const user2Proj1 = createDockLayoutPersistence({
      userId: "user-2",
      projectId: "proj-1",
      storage,
    });
    const restoredOtherUser = user2Proj1.restore(context, fallback);

    expect(Object.keys(restoredOtherUser.panels).sort()).toEqual([
      mainFile.id,
      "project",
    ]);

    // The same account on another project gets the default layout.
    const user1Proj2 = createDockLayoutPersistence({
      userId: "user-1",
      projectId: "proj-2",
      storage,
    });
    const restoredOtherProject = user1Proj2.restore(context, fallback);

    expect(Object.keys(restoredOtherProject.panels).sort()).toEqual([
      mainFile.id,
      "project",
    ]);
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

    const raw = serializeDockLayout(layout);

    expect(raw).not.toBeNull();
    expect(raw!).not.toContain("TOP SECRET DRAFT");
    expect(raw!).not.toContain("secret-title.tex");
    expect(raw!).not.toContain("params");
    expect(raw!).not.toContain("title");
  });

  test("ignores deleted files, stale outputs, unauthorized panels, and unknown components", () => {
    let layout = addDockPanel(createEmptyDockLayout(), filePanel(mainFile));
    layout = addDockPanel(layout, filePanel(refsFile));
    layout = addDockPanel(layout, outputPanel("stale.pdf"), {
      position: "right",
    });
    layout = addDockPanel(layout, toolPanel("agent"), { position: "left" });
    layout = addDockPanel(layout, toolPanel("settings"), { position: "right" });

    const raw = serializeDockLayout(layout);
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
    const fallback = () => defaultProjectDockLayout(projectFiles, mainFile.id);
    const context = { filesById };

    // 1. All panels deleted -> fallback.
    const staleOnly = serializeDockLayout(
      addDockPanel(createEmptyDockLayout(), {
        id: "deleted-file",
        component: "editor",
        title: "gone.tex",
      }),
    );

    expect(restoreDockLayout(staleOnly, context)).toBeNull();

    // 2. Malformed JSON, wrong version, prototype keys, invalid nodes -> fallback.
    expect(restoreDockLayout("{not json", context)).toBeNull();
    expect(
      restoreDockLayout(
        JSON.stringify({ version: 2, root: null, panels: {} }),
        context,
      ),
    ).toBeNull();
    expect(
      restoreDockLayout(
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
      removeItem() {
        throw new Error("SecurityError");
      },
    };
    const persistence = createDockLayoutPersistence({
      userId: "user-1",
      projectId: "proj-1",
      storage: brokenStorage,
    });
    const restored = persistence.restore(context, fallback);

    expect(Object.keys(restored.panels).sort()).toEqual([
      mainFile.id,
      "project",
    ]);
    expect(() => {
      persistence.scheduleSave(
        addDockPanel(createEmptyDockLayout(), toolPanel("agent")),
      );
      persistence.flush();
    }).not.toThrow();
  });

  test("debounces rapid resize updates and flushes on dispose", async () => {
    const { storage, writes } = memoryStorage();
    const fallback = () => defaultProjectDockLayout(projectFiles, mainFile.id);
    const context = { filesById };

    const persistence = createDockLayoutPersistence({
      userId: "user-1",
      projectId: "proj-1",
      storage,
      delayMs: 30,
    });
    const initial = persistence.restore(context, fallback);

    expect(initial.root?.type).toBe("split");

    const splitId = initial.root?.type === "split" ? initial.root.id : "";

    // Simulate 10 drag frames synchronously.
    let current = initial;
    for (let i = 1; i <= 10; i += 1) {
      current = resizeDockSplit(current, splitId, [50 + i, 50 - i]);
      persistence.scheduleSave(current);
    }

    // No synchronous write during drag frames.
    expect(writes).toHaveLength(0);

    // Wait for debounce window.
    await new Promise((resolve) => setTimeout(resolve, 60));

    expect(writes).toHaveLength(1);

    // Scheduling the exact same layout again does not write.
    persistence.scheduleSave(current);
    await new Promise((resolve) => setTimeout(resolve, 60));

    expect(writes).toHaveLength(1);

    // A pending write is flushed synchronously on dispose.
    const finalLayout = resizeDockSplit(current, splitId, [40, 60]);
    persistence.scheduleSave(finalLayout);

    expect(writes).toHaveLength(1);

    persistence.dispose();

    expect(writes).toHaveLength(2);
  });

  test("panel launcher opens or focuses an existing background tab without closing or duplicating", () => {
    let layout = defaultProjectDockLayout(projectFiles, mainFile.id);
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
