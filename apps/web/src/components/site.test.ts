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

for (const reduced of [false, true]) {
  test(`landing scenes show the shared edit on first render (reduced motion: ${reduced})`, () => {
    setReducedMotion(reduced);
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

    const workspace = host.querySelector(
      '[aria-label="Shared research workspace"]',
    );

    expect(workspace?.querySelector("article")?.textContent).toContain(
      "Figure 1",
    );
    expect(workspace?.textContent).toContain("Alex Park");
    expect(workspace?.textContent).toContain("Texfolia Agent");
    expect(workspace?.textContent).toMatch(/Maya Chen\s+Accepted/);
    expect(host.querySelector("ins")?.textContent).toContain("decay bounds");
    expect(host.textContent).toContain("Accepted by Maya Chen");
    expect(host.textContent).toContain("Connected");
    expect(host.textContent).toContain("Synced");
    expect(
      host.querySelectorAll('[aria-label="Coauthors editing a paragraph"] b'),
    ).toHaveLength(2);
    expect(host.querySelector("button")).toBeNull();
  });
}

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
