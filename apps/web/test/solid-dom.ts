import { afterAll } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { transform } from "@solidjs/compiler";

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

if (!Element.prototype.getAnimations) {
  Element.prototype.getAnimations = () => [];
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

export const { render, delegateEvents } = (await import(
  solidWebPath
)) as typeof import("@solidjs/web");
// The browser runtime registers delegated clicks before loading the SDK.
delegateEvents(["click"]);
export const { createSignal } = (await import(
  solidJsPath
)) as typeof import("solid-js");

afterAll(() => {
  GlobalRegistrator.unregister();
});
