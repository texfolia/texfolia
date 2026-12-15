import { afterAll, afterEach, expect, test } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { transform } from "@solidjs/compiler";
import { createAgent } from "@ui-sdk/solid/agent";

import type { VariantId } from "../editor/themes/catalog";
import type { AccountSettingsStore } from "./settings.functions";
import { defaultSettings, type Settings } from "./settings.schema";

declare global {
  var __UI_SDK_STRICT__: boolean | undefined;
}
globalThis.__UI_SDK_STRICT__ = true;

GlobalRegistrator.register({ url: "http://localhost:3000" });

// happy-dom lacks native Popover and matchMedia helpers used by ui-sdk and ThemeProvider.
if (!HTMLElement.prototype.showPopover) {
  HTMLElement.prototype.showPopover = function showPopover() {
    this.dataset.popoverOpen = "true";
  };
  HTMLElement.prototype.hidePopover = function hidePopover() {
    delete this.dataset.popoverOpen;
  };
}
if (!window.matchMedia) {
  window.matchMedia = (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  });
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
  name: "solid-test-jsx",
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

const { render } = (await import(
  solidWebPath
)) as typeof import("@solidjs/web");
const { ThemeProvider } = await import("../editor/themes/theme-provider");
const { AppearancePage } = await import("./appearance-page");

function memoryStore(
  initial: Settings = defaultSettings,
): AccountSettingsStore {
  let current = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => current,
    isLoaded: () => true,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async save(next) {
      current = next;
      for (const listener of listeners) listener();
    },
    async refresh() {},
  };
}

const agent = createAgent();
let dispose: (() => void) | undefined;
let host: HTMLDivElement | undefined;

afterEach(() => {
  dispose?.();
  dispose = undefined;
  host?.remove();
  host = undefined;
});

afterAll(() => {
  GlobalRegistrator.unregister();
});

test("an agent can find every control on Appearance and change themes and editor settings", async () => {
  const store = memoryStore();
  host = document.createElement("div");
  document.body.appendChild(host);
  dispose = render(
    () =>
      ThemeProvider({
        store,
        get children() {
          return AppearancePage({ store });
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
    "Color scheme",
    "Search themes",
    "Edit colors",
    "Custom Light",
    "Custom Dark",
    "Texfolia Light",
    "Texfolia Dark",
    "Wrap long lines",
    "Inline equation preview",
  ]) {
    expect(labels, `${label} is missing from snapshot`).toContain(label);
  }

  const first = await agent.act({
    steps: [
      { ref: "Color scheme", action: "setValue", args: ["Dark"] },
      { ref: "Search themes", action: "setValue", args: ["Dracula"] },
    ],
  });

  expect(first.ok, first.error?.message).toBe(true);
  expect(store.get().appearance.scheme).toBe("dark");

  const pickDracula = await agent.act({
    steps: [{ ref: "Dracula Dark", action: "toggle" }],
  });

  expect(pickDracula.ok, pickDracula.error?.message).toBe(true);
  expect(store.get().appearance.dark).toBe("dracula/dark" as VariantId);

  const filterCatppuccin = await agent.act({
    steps: [{ ref: "Search themes", action: "setValue", args: ["Catppuccin"] }],
  });

  expect(filterCatppuccin.ok, filterCatppuccin.error?.message).toBe(true);

  const pickMocha = await agent.act({
    steps: [{ ref: "Catppuccin Mocha", action: "toggle" }],
  });

  expect(pickMocha.ok, pickMocha.error?.message).toBe(true);
  expect(store.get().appearance.dark).toBe("catppuccin/mocha" as VariantId);

  const switches = await agent.act({
    steps: [
      { ref: "Search themes", action: "setValue", args: [""] },
      { ref: "Font size", action: "setValue", args: [16] },
      { ref: "Wrap long lines", action: "toggle" },
      { ref: "Inline equation preview", action: "toggle" },
    ],
  });

  expect(switches.ok, switches.error?.message).toBe(true);
  expect(store.get().editor.wrapLines).toBe(false);
  expect(store.get().editor.equationPreview).toBe(false);

  const openDrawer = await agent.act({
    steps: [{ ref: "Edit colors", action: "press" }],
  });

  expect(openDrawer.ok, openDrawer.error?.message).toBe(true);

  const drawerComponents = agent
    .snapshot()
    .filter((entry) => !entry.offPage && entry.component !== "more");
  for (const entry of drawerComponents) {
    expect(
      entry.label,
      `${entry.component} ${entry.ref} has no name`,
    ).toBeTruthy();
  }
  const drawerLabels = drawerComponents.map((entry) => entry.label);
  for (const label of [
    "Custom theme",
    "Custom variant mode",
    "Start from preset",
    "Import",
    "Export",
    "Reset",
  ]) {
    expect(drawerLabels, `${label} is missing from drawer snapshot`).toContain(
      label,
    );
  }

  const editCustomAction = await agent.act({
    steps: [
      { ref: "Custom variant mode", action: "setValue", args: ["Light"] },
    ],
  });

  expect(editCustomAction.ok, editCustomAction.error?.message).toBe(true);
  expect(store.get().appearance.light).toBe("custom/light");

  const closeDrawer = await agent.act({
    steps: [{ ref: "Custom theme", action: "press", args: ["Done"] }],
  });

  expect(closeDrawer.ok, closeDrawer.error?.message).toBe(true);
});
