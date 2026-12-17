import { afterAll, afterEach, expect, test } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { transform } from "@solidjs/compiler";
import { createAgent } from "@ui-sdk/solid/agent";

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
if (!Element.prototype.getAnimations) {
  Element.prototype.getAnimations = () => [];
}

const originalMatchMedia = window.matchMedia;
function setReducedMotion(matches: boolean) {
  window.matchMedia = (query: string) => ({
    matches: query.includes("prefers-reduced-motion") ? matches : false,
    media: query,
    onchange: null,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() {
      return false;
    },
  });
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
  name: "solid-site-test-jsx",
  setup(build) {
    build.onResolve({ filter: /^solid-js$/ }, () => ({ path: solidJsPath }));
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

const { render } = (await import(
  solidWebPath
)) as typeof import("@solidjs/web");
const {
  Accordion,
  AccordionHeader,
  AccordionItem,
  AccordionPanel,
  AccordionTrigger,
} = await import("~/components/ui/accordion");
const { DeveloperSection } = await import("~/components/site/landing-sections");
const {
  GitSyncMiniature,
  LiveCoeditMiniature,
  McpAgentMiniature,
  ReviewSuggestionMiniature,
} = await import("~/components/site/product-miniatures");
const { WorkspaceShowcase } =
  await import("~/components/site/workspace-showcase");

const { DesktopNavigation } = await import("~/components/site/site-navigation");
const agent = createAgent();
let dispose: (() => void) | undefined;
let host: HTMLDivElement | undefined;

afterEach(() => {
  dispose?.();
  dispose = undefined;
  host?.remove();
  host = undefined;
  window.matchMedia = originalMatchMedia;
});

afterAll(() => {
  GlobalRegistrator.unregister();
});

test("hero miniature starts on a readable frame, steps through revision to PDF update, and replays", async () => {
  setReducedMotion(false);
  host = document.createElement("div");
  document.body.appendChild(host);
  dispose = render(() => WorkspaceShowcase(), host);

  const components = agent
    .snapshot()
    .filter(
      (entry) =>
        !entry.offPage &&
        entry.component !== "more" &&
        entry.component !== "closed",
    );
  for (const entry of components) {
    expect(
      entry.label,
      `${entry.component} ${entry.ref} has no name`,
    ).toBeTruthy();
  }

  const labels = components.map((entry) => entry.label);
  for (const label of [
    "Replay workflow preview",
    "Open files",
    "Workspace pane",
  ]) {
    expect(labels, `${label} is missing from snapshot`).toContain(label);
  }

  expect(host.textContent).toContain("Maya Chen");
  expect(host.textContent).toContain("Displacement over time.");

  const propose = await agent.act({
    steps: [{ ref: "Propose", action: "press" }],
  });

  expect(propose.ok, propose.error?.message).toBe(true);
  expect(host.textContent).toContain("figures/envelope.tex");
  expect(host.textContent).toContain("Accept edit");

  const accept = await agent.act({
    steps: [{ ref: "Accept edit", action: "press" }],
  });

  expect(accept.ok, accept.error?.message).toBe(true);
  expect(host.textContent).toContain("Accepted by Alex Park");

  const updated = await agent.act({
    steps: [{ ref: "PDF updated", action: "press" }],
  });

  expect(updated.ok, updated.error?.message).toBe(true);
  expect(host.textContent).toContain("Updated PDF");
  expect(host.textContent).toContain(
    "Displacement and spectral decay bounds ±Ae^(−γt).",
  );

  const replay = await agent.act({
    steps: [{ ref: "Replay workflow preview", action: "press" }],
  });

  expect(replay.ok, replay.error?.message).toBe(true);
  expect(host.textContent).toContain("Displacement over time.");

  const switchFile = await agent.act({
    steps: [{ ref: "Open files", action: "select", args: ["proofs.tex"] }],
  });

  expect(switchFile.ok, switchFile.error?.message).toBe(true);
  expect(host.textContent).toContain("Exponential bound");
});

test("hero and secondary miniatures render clear static final states under reduced motion", async () => {
  setReducedMotion(true);
  host = document.createElement("div");
  document.body.appendChild(host);
  dispose = render(
    () => [
      WorkspaceShowcase(),
      ReviewSuggestionMiniature(),
      McpAgentMiniature(),
      LiveCoeditMiniature(),
      GitSyncMiniature(),
    ],
    host,
  );

  await Promise.resolve();

  expect(host.textContent).toContain("Accepted by Alex Park");
  expect(host.textContent).toContain("Updated PDF");
  expect(host.textContent).toContain("0 warnings");
  expect(host.textContent).toContain("200 · 0 err");
  expect(host.textContent).toContain("SyncTeX · L3");
  expect(host.textContent).toContain("Up to date");

  const labels = agent
    .snapshot()
    .filter(
      (entry) =>
        !entry.offPage &&
        entry.component !== "more" &&
        entry.component !== "closed",
    )
    .map((entry) => entry.label);

  for (const label of [
    "Replay workflow preview",
    "Replay review preview",
    "Replay MCP preview",
    "Replay co-editing preview",
    "Replay Git sync preview",
  ]) {
    expect(labels, `${label} is missing from snapshot`).toContain(label);
  }
});

test("developer section tabs switch panels through ui-sdk", async () => {
  host = document.createElement("div");
  document.body.appendChild(host);
  dispose = render(() => DeveloperSection(), host);

  const components = agent
    .snapshot()
    .filter(
      (entry) =>
        !entry.offPage &&
        entry.component !== "more" &&
        entry.component !== "closed",
    );
  for (const entry of components) {
    expect(entry.label).toBeTruthy();
  }

  expect(host.textContent).toContain("texfolia lint main.tex");

  const toApi = await agent.act({
    steps: [
      { ref: "Developer tools", action: "select", args: ["Compile API"] },
    ],
  });

  expect(toApi.ok, toApi.error?.message).toBe(true);
  expect(host.textContent).toContain("/api/v1/compile");

  const toMcp = await agent.act({
    steps: [{ ref: "Developer tools", action: "select", args: ["MCP Server"] }],
  });

  expect(toMcp.ok, toMcp.error?.message).toBe(true);
  expect(host.textContent).toContain("https://texfolia.com/mcp");
});

test("reusable ui accordion expands items through ui-sdk", async () => {
  host = document.createElement("div");
  document.body.appendChild(host);
  dispose = render(
    () =>
      Accordion({
        "aria-label": "Pricing FAQ",
        defaultValue: ["a"],
        get children() {
          return [
            AccordionItem({
              value: "a",
              get children() {
                return [
                  AccordionHeader({
                    get children() {
                      return AccordionTrigger({ children: "First question" });
                    },
                  }),
                  AccordionPanel({ children: "First answer." }),
                ];
              },
            }),
            AccordionItem({
              value: "b",
              get children() {
                return [
                  AccordionHeader({
                    get children() {
                      return AccordionTrigger({ children: "Second question" });
                    },
                  }),
                  AccordionPanel({ children: "Second answer." }),
                ];
              },
            }),
          ];
        },
      }),
    host,
  );

  expect(host.textContent).toContain("First answer.");

  const openSecond = await agent.act({
    steps: [{ ref: "Pricing FAQ", action: "open", args: ["b"] }],
  });

  expect(openSecond.ok, openSecond.error?.message).toBe(true);
  expect(host.textContent).toContain("Second answer.");
});

test("an agent can open Resources and find Docs", async () => {
  host = document.createElement("div");
  document.body.appendChild(host);
  dispose = render(() => DesktopNavigation({ isPricing: false }), host);
  const menu = agent.snapshot().find((entry) => entry.label === "Main");

  expect(menu?.items?.map((item) => item.label)).toEqual([
    "Product",
    "Use cases",
    "Resources",
  ]);

  const opened = await agent.act({
    steps: [{ ref: "Main", action: "setValue", args: ["Resources"] }],
  });

  expect(opened.ok, opened.error?.message).toBe(true);
  expect(
    host.querySelector('a[href="https://docs.texfolia.com/"]')?.textContent,
  ).toStartWith("Docs");
});
