import { afterEach, expect, mock, test } from "bun:test";

import { createAgent } from "@ui-sdk/solid/agent";

import { render } from "../../test/solid-dom";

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

void mock.module("./site-header", () => ({ SiteHeader: () => null }));
const { default: Pricing } = await import("~/routes/pricing");
const { DeveloperSection } =
  await import("~/components/home/developer-section");
const {
  GitSyncMiniature,
  LiveCoeditMiniature,
  McpAgentMiniature,
  ReviewSuggestionMiniature,
} = await import("~/components/home/product-miniatures");
const { WorkspaceShowcase } =
  await import("~/components/home/workspace-showcase");

const { DesktopNavigation } = await import("./site-navigation");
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

  for (const [tab, example] of [
    ["Language Server", "texfolia.toml"],
    ["Compile API", "/api/v1/compile"],
    ["MCP Server", "https://texfolia.com/mcp"],
    ["CLI & Linter", "texfolia lint main.tex"],
  ] as const) {
    const result = await agent.act({
      steps: [{ ref: "Developer tools", action: "select", args: [tab] }],
    });

    expect(result.ok, result.error?.message).toBe(true);
    expect(host.textContent).toContain(example);
  }
});

test("an agent can open answers on the pricing page", async () => {
  host = document.createElement("div");
  document.body.appendChild(host);
  dispose = render(Pricing, host);
  const result = await agent.act({
    steps: [
      { ref: "Frequently asked questions", action: "open", args: ["engines"] },
    ],
  });

  expect(result.ok, result.error?.message).toBe(true);
  expect(host.querySelector('[aria-expanded="true"]')?.textContent).toContain(
    "Which TeX Live engines",
  );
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
