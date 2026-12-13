import { expect, test } from "bun:test";

import type { DockLayout } from "#/components/ui/dock-primitive";

import {
  defaultWorkspaceChrome,
  initialWorkspaceChrome,
  readWorkspaceLayout,
  restoreWorkspaceDock,
  type WorkspaceChrome,
  workspaceLayoutKey,
} from "./workspace-layout";

test("workspace memory is isolated by user and project", () => {
  expect(workspaceLayoutKey("u1", "p1")).toBe(
    "texfolia.workspace.layout.v1:u1:p1",
  );
  expect(workspaceLayoutKey("u1", "p1")).not.toBe(
    workspaceLayoutKey("u2", "p1"),
  );
  expect(workspaceLayoutKey("u1", "p1")).not.toBe(
    workspaceLayoutKey("u1", "p2"),
  );
});

test("layout memory restores chrome and the opaque dock; corrupt or invalid chrome recovers safely", () => {
  const chrome = {
    ...defaultWorkspaceChrome,
    agentsOpen: false,
    rightWidth: 400,
    rightView: "outline",
  } satisfies WorkspaceChrome;

  expect(
    readWorkspaceLayout(JSON.stringify({ chrome, dock: { panels: {} } })),
  ).toEqual({ chrome, dock: { panels: {} } });

  for (const raw of [
    null,
    "{",
    JSON.stringify({ chrome: { ...chrome, rightWidth: -1 } }),
    JSON.stringify({ chrome: { ...chrome, rightView: "unknown" } }),
  ])
    expect(readWorkspaceLayout(raw).chrome).toEqual(defaultWorkspaceChrome);
});

test("first-open sidebar defaults adapt to viewport width and assistant access", () => {
  expect(
    initialWorkspaceChrome({ assistantAvailable: true, width: 1440 }),
  ).toMatchObject({ agentsOpen: true, rightOpen: true });
  expect(
    initialWorkspaceChrome({ assistantAvailable: false, width: 1440 }),
  ).toMatchObject({ agentsOpen: false, rightOpen: true });
  expect(
    initialWorkspaceChrome({ assistantAvailable: true, width: 1024 }),
  ).toMatchObject({ agentsOpen: false, rightOpen: true });
  expect(
    initialWorkspaceChrome({ assistantAvailable: true, width: 390 }),
  ).toMatchObject({ agentsOpen: false, rightOpen: false });

  const fallback = initialWorkspaceChrome({
    assistantAvailable: false,
    width: 390,
  });

  expect(readWorkspaceLayout(null, fallback).chrome).toEqual(fallback);
});

test("the bottom panel is closed by default, including for layouts saved before it existed", () => {
  expect(defaultWorkspaceChrome.panelOpen).toBe(false);

  const {
    panelOpen: _open,
    panelHeight: _height,
    panelView: _view,
    ...legacy
  } = defaultWorkspaceChrome;

  expect(
    readWorkspaceLayout(JSON.stringify({ chrome: legacy })).chrome,
  ).toEqual(defaultWorkspaceChrome);

  const open = {
    ...defaultWorkspaceChrome,
    panelOpen: true,
    panelView: "logs",
  } satisfies WorkspaceChrome;

  expect(readWorkspaceLayout(JSON.stringify({ chrome: open })).chrome).toEqual(
    open,
  );

  const terminal = { ...open, panelView: "terminal" } satisfies WorkspaceChrome;

  expect(
    readWorkspaceLayout(JSON.stringify({ chrome: terminal })).chrome,
  ).toEqual(terminal);
});

test("restored editor tabs refresh titles from current project nodes and drop unavailable panels", () => {
  let restored: DockLayout | undefined;
  const dock = {
    restoreLayout: (value: DockLayout) => {
      restored = value;
    },
    clear: () => {
      restored = undefined;
    },
  };
  const node = { id: "n1", kind: "text", name: "renamed.tex" };
  const ok = restoreWorkspaceDock(
    dock,
    {
      version: 1,
      root: {
        type: "group",
        id: "g-1",
        tabs: ["n1", "stale"],
        activeTab: "stale",
      },
      panels: {
        n1: {
          id: "n1",
          component: "editor",
          title: "main.tex",
          params: { node },
        },
        stale: {
          id: "stale",
          component: "editor",
          title: "deleted.tex",
        },
      },
      activeGroupId: "g-1",
      activePanelId: "stale",
    },
    [node],
    (id) => id === "stale",
  );

  expect(ok).toBe(true);
  expect(restored?.panels.n1?.title).toBe("renamed.tex");
  expect(restored?.panels.stale).toBeUndefined();
  expect(restored?.activePanelId).toBe("n1");
});

test("the scratchpad and its preview restore without a project file", () => {
  let restored: DockLayout | undefined;
  const dock = {
    restoreLayout: (value: DockLayout) => {
      restored = value;
    },
    clear: () => {
      restored = undefined;
    },
  };
  const restore = (scratchpadPanel: string) =>
    restoreWorkspaceDock(
      dock,
      {
        version: 1,
        root: {
          type: "group",
          id: "g-1",
          tabs: [scratchpadPanel, "markdown:scratchpad"],
          activeTab: scratchpadPanel,
        },
        panels: {
          [scratchpadPanel]: {
            id: scratchpadPanel,
            component: "scratchpad",
            params: { injected: true },
          },
          "markdown:scratchpad": {
            id: "markdown:scratchpad",
            component: "markdown",
            params: { source: "stale notes" },
          },
        },
        activeGroupId: "g-1",
        activePanelId: scratchpadPanel,
      },
      [],
    );

  expect(restore("scratchpad")).toBe(true);
  expect(restored?.panels.scratchpad?.params).toEqual({});
  expect(restored?.panels["markdown:scratchpad"]?.params).toEqual({
    source: "",
  });
  expect(restore("other")).toBe(false);
});
