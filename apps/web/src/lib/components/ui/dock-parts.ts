import type { PrimitiveHandle } from "@ui-sdk/svelte/primitive";
import type { Snippet } from "svelte";
import { getContext, setContext } from "svelte";

import type { dock, DockPanel } from "#lib/primitives/dock/index.ts";

export type DockRenderContext = {
  handle: PrimitiveHandle<typeof dock>;
  getLayout: () => ReturnType<PrimitiveHandle<typeof dock>["api"]["getLayout"]>;
  getStacked: () => boolean;
  getRenderPanel: () => Snippet<[DockPanel]>;
  getRenderTabIcon: () => Snippet<[DockPanel]> | undefined;
  getRenderNewMenu: () => Snippet<[string | undefined]> | undefined;
};

const DOCK_CTX = Symbol("dock-render-context");
const PANEL_TOOLS_CTX = Symbol("dock-panel-tools-host");

export function setDockContext(ctx: DockRenderContext) {
  setContext(DOCK_CTX, ctx);
}

export function getDockContext(): DockRenderContext {
  return getContext<DockRenderContext>(DOCK_CTX);
}

export function setPanelToolsHost(getter: () => HTMLElement | null) {
  setContext(PANEL_TOOLS_CTX, getter);
}

export function getPanelToolsHost(): (() => HTMLElement | null) | undefined {
  return getContext<() => HTMLElement | null>(PANEL_TOOLS_CTX);
}
