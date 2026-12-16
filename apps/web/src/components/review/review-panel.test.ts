import { afterAll, afterEach, expect, mock, test } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { transform } from "@solidjs/compiler";
import { createAgent } from "@ui-sdk/solid/agent";

import type { ProjectCommentThreadItem } from "~/lib/comments/schema";
import type {
  ProjectContextValue,
  ReviewDraft,
} from "~/providers/project-provider";

declare global {
  var __UI_SDK_STRICT__: boolean | undefined;
}
globalThis.__UI_SDK_STRICT__ = true;

GlobalRegistrator.register({ url: "http://localhost:3000" });

if (!HTMLElement.prototype.showPopover) {
  HTMLElement.prototype.showPopover = function showPopover() {
    this.dataset.popoverOpen = "true";
  };
  HTMLElement.prototype.hidePopover = function hidePopover() {
    delete this.dataset.popoverOpen;
  };
}
if (!globalThis.ResizeObserver) {
  globalThis.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

const solidJsPath = Bun.resolveSync("solid-js", import.meta.dir).replace(
  /dist\/server(?:\.[^/]+)?\.js$/,
  "dist/solid.js",
);
const solidWebPath = Bun.resolveSync("@solidjs/web", import.meta.dir).replace(
  /dist\/server(?:\.[^/]+)?\.js$/,
  "dist/web.js",
);

Bun.plugin({
  name: "solid-review-test-jsx",
  setup(build) {
    build.onResolve({ filter: /^solid-js$/ }, () => ({
      path: solidJsPath,
    }));
    build.onResolve({ filter: /^@solidjs\/web$/ }, () => ({
      path: solidWebPath,
    }));
    build.onLoad(
      { filter: /solid-js\/dist\/server(?:\.[^/]+)?\.js$/ },
      async () => ({
        contents: await Bun.file(solidJsPath).text(),
        loader: "js",
      }),
    );
    build.onLoad(
      { filter: /@solidjs\/web\/dist\/server(?:\.[^/]+)?\.js$/ },
      async () => ({
        contents: await Bun.file(solidWebPath).text(),
        loader: "js",
      }),
    );
    build.onLoad({ filter: /\.module\.css$/ }, () => ({
      contents:
        "export default new Proxy({}, { get: (_, prop) => String(prop) });",
      loader: "js",
    }));
    build.onLoad({ filter: /\.(tsx|jsx)$/ }, async (args) => {
      const source = await Bun.file(args.path).text();
      const { code } = transform(source, {
        filename: args.path,
        generate: "dom",
        moduleName: solidWebPath,
      });
      return {
        contents: code,
        loader: args.path.endsWith(".tsx") ? "ts" : "js",
      };
    });
  },
});

void mock.module("cloudflare:workers", () => ({ env: {} }));

const { createSignal } = (await import(
  solidJsPath
)) as typeof import("solid-js");
const { render } = (await import(
  solidWebPath
)) as typeof import("@solidjs/web");
const { ProjectContext } = await import("~/providers/project-provider");
const { ReviewPanel } = await import("./review-panel");

let approveConfirm = false;
const agent = createAgent({
  allow: (step) => !step.confirm || approveConfirm,
});

let dispose: (() => void) | undefined;
let host: HTMLDivElement | undefined;

afterEach(() => {
  approveConfirm = false;
  dispose?.();
  dispose = undefined;
  host?.remove();
  host = undefined;
});

afterAll(() => {
  GlobalRegistrator.unregister();
});

const sampleThread: ProjectCommentThreadItem = {
  id: "11111111-1111-4111-8111-111111111111",
  projectId: "22222222-2222-4222-8222-222222222222",
  nodeId: "33333333-3333-4333-8333-333333333333",
  path: "main.tex",
  kind: "suggestion",
  status: "open",
  quote: "old wording",
  contextBefore: "",
  contextAfter: "",
  fromOffset: 0,
  toOffset: 11,
  startLine: 4,
  endLine: 4,
  suggestedText: "clearer wording",
  authorId: "user-1",
  authorName: "Ada",
  createdByAgent: true,
  resolvedById: null,
  resolvedByName: null,
  resolvedAt: null,
  createdAt: Date.now(),
  updatedAt: Date.now(),
  comments: [
    {
      id: "44444444-4444-4444-8444-444444444444",
      threadId: "11111111-1111-4111-8111-111111111111",
      authorId: "user-1",
      authorName: "Texfolia assistant",
      createdByAgent: true,
      body: "Tighter phrasing for the abstract.",
      createdAt: Date.now(),
      updatedAt: Date.now(),
    },
  ],
};

test("an agent can inspect and operate every ui-sdk control in ReviewPanel", async () => {
  const [draft, setDraft] = createSignal<ReviewDraft | null>({
    nodeId: sampleThread.nodeId,
    path: "main.tex",
    kind: "suggestion",
    anchor: {
      quote: "old wording",
      contextBefore: "",
      contextAfter: "",
      fromOffset: 0,
      toOffset: 11,
      startLine: 4,
      endLine: 4,
    },
  });
  const [selectedId, setSelectedId] = createSignal<string | null>(null);
  const revealed: [string, number][] = [];

  const mockProject = {
    id: sampleThread.projectId,
    name: "Paper",
    userId: "user-1",
    state: {
      role: "editor",
      canReview: true,
      canWrite: true,
      nodes: [],
      gitBranch: null,
      status: "",
      building: false,
      saving: false,
      sourceChanged: false,
      bottomOpen: false,
      bottomPanel: "problems",
    },
    activePanelId: () => sampleThread.nodeId,
    filesById: () =>
      new Map([
        [
          sampleThread.nodeId,
          { id: sampleThread.nodeId, path: "main.tex", kind: "text" as const },
        ],
      ]),
    reviewThreads: () => [sampleThread],
    reviewLoading: () => false,
    selectedReviewThreadId: selectedId,
    reviewDraft: draft,
    refreshReviewThreads: async () => {},
    refreshFiles: async () => {},
    saveSources: async () => {},
    setStatus: () => {},
    startReviewDraft: (next: ReviewDraft) => setDraft(next),
    clearReviewDraft: () => setDraft(null),
    selectReviewThread: (id: string | null) => setSelectedId(id),
    revealSource: (path: string, line: number) => {
      revealed.push([path, line]);
    },
  } as unknown as ProjectContextValue;

  host = document.createElement("div");
  document.body.appendChild(host);
  dispose = render(
    () =>
      ProjectContext({
        value: mockProject,
        get children() {
          return ReviewPanel();
        },
      }),
    host,
  );

  const components = agent
    .snapshot()
    .filter((entry) => !entry.offPage && entry.component !== "more");

  for (const entry of components) {
    expect(
      entry.label,
      `${entry.component} ${entry.ref} has no name`,
    ).toBeTruthy();
  }

  const labels = components.map((entry) => entry.label);

  for (const label of [
    "Filter status",
    "This file",
    "New comment",
    "Suggested replacement",
    "Jump to main.tex L4",
    "Accept",
    "Reject",
    "Delete thread in main.tex L4",
  ]) {
    expect(labels, `${label} is missing from the snapshot`).toContain(label);
  }

  const filterAndEdit = await agent.act({
    steps: [
      { ref: "Filter status", action: "setValue", args: ["All"] },
      { ref: "This file", action: "toggle" },
      {
        ref: "Suggested replacement",
        action: "setValue",
        args: ["updated phrasing"],
      },
      { ref: "Jump to main.tex L4", action: "press" },
    ],
  });

  expect(filterAndEdit.ok, filterAndEdit.error?.message).toBe(true);
  expect(selectedId()).toBe(sampleThread.id);
  expect(revealed).toEqual([["main.tex", 4]]);

  const blockedDelete = await agent.act({
    steps: [{ ref: "Delete thread in main.tex L4", action: "press" }],
  });

  expect(blockedDelete.ok).toBe(false);
});
